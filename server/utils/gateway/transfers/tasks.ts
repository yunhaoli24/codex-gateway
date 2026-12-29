import { withTransferLane } from "./scheduler";
import { EventEmitter } from "@posva/event-emitter";
import { rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { createError } from "h3";
import { isDownload, type TransferTask } from "~~/shared/transfer-task";
import type { RealtimeServerMessage } from "~~/shared/types";
import { currentGatewayUserId } from "../state/memory";
import { sshConnections } from "../infra/host-services";
import { hostStore } from "../state/hosts";
import { releaseDownload } from "./download";
import { transfer, type StagedFile } from "./transfer";

type Update = Extract<
  RealtimeServerMessage,
  { type: "transfers.changed" | "transfers.removed" | "transfers.progress" }
>;
const events = new EventEmitter<{ update: { userId: number; message: Update } }>();
interface Job {
  userId: number;
  task: TransferTask;
  sources: StagedFile[];
  tempDir: string;
  key: string;
  lane: string;
  ticket?: string;
  expiry?: NodeJS.Timeout;
}
const jobs = new Map<string, Job>();
export function subscribeTransfers(userId: number, send: (message: Update) => void) {
  return events.on("update", (event) => {
    if (event.userId === userId) send(event.message);
  });
}
export function snapshot(userId: number) {
  return Array.from(jobs.values())
    .filter((job) => job.userId === userId)
    .map((job) => job.task);
}
export function ownedJob(id: string) {
  const job = jobs.get(id);
  if (!job || job.userId !== currentGatewayUserId())
    throw createError({ statusCode: 404, statusMessage: "Transfer not found" });
  return job;
}
function checkCapacity(userId: number) {
  if (snapshot(userId).filter((t) => t.phase !== "failed" && t.phase !== "complete").length >= 8)
    throw createError({ statusCode: 429, statusMessage: "Too many pending transfers" });
}
export function submit(
  task: TransferTask,
  paths: string[],
  tempDir: string,
  key: string,
  lane: string,
  archive?: { project: string; root: string },
) {
  const userId = currentGatewayUserId();
  if (userId === null) throw createError({ statusCode: 401 });
  checkCapacity(userId);
  const sources = paths.map((localPath, i) => ({
    localPath,
    archive,
    retries: 0,
    checkpoint: {
      offset: 0,
      created: false,
      temporary: posix.join(
        posix.dirname(task.files[i]!.path),
        ".codex-gateway-upload-" + randomUUID() + ".tmp",
      ),
    },
  }));
  const job = { task, sources, userId, tempDir, key, lane };
  jobs.set(task.id, job);
  start(job);
}
export function retryTransfer(id: string) {
  const job = ownedJob(id);
  if (
    job.task.phase !== "failed" ||
    (!isDownload(job.task) && !job.task.files.some((f) => f.error === "remoteFileUploadFailed"))
  )
    throw createError({ statusCode: 409 });
  checkCapacity(job.userId);
  clearTimeout(job.expiry);
  for (const [index, file] of job.task.files.entries())
    if (isDownload(job.task) || file.error === "remoteFileUploadFailed") {
      job.sources[index]!.retries++;
      file.status = "pending";
      file.error = null;
    }
  start(job);
  return job.task;
}
function start(job: Job) {
  const { task, userId } = job;
  task.phase = "queued";
  const notify = () =>
    events.emit("update", { userId, message: { type: "transfers.changed", task } });
  notify();
  void withTransferLane(job.lane, () => run(job, notify)).catch((error) =>
    console.error("[transfers]", error),
  );
}
async function run(job: Job, notify: () => void) {
  const { task, userId, sources, tempDir, key } = job;
  const progress = (loaded: number, speed: number) => {
    if (task.loaded === loaded && task.speed === speed) return;
    const message: Update = { type: "transfers.progress", id: task.id };
    if (task.loaded !== loaded) message.loaded = loaded;
    if (task.speed !== speed) message.speed = speed;
    task.loaded = loaded;
    task.speed = speed;
    events.emit("update", { userId, message });
  };
  try {
    for (const [index, file] of task.files.entries()) {
      if (file.status === "pending")
        await transfer(task, index, sources[index]!, key, notify, progress);
    }
  } finally {
    task.speed = 0;
    task.phase = task.files.some((file) => file.status !== "success") ? "failed" : "complete";
    const keep =
      isDownload(task) || task.files.some((file) => file.error === "remoteFileUploadFailed");
    job.expiry = setTimeout(() => expire(job), 15 * 60_000);
    job.expiry.unref();
    // Bound failed staging independently; retryable failures never occupy active slots.
    const failures = [...jobs.values()].filter(
      (j) => j.userId === userId && j.task.phase === "failed" && j.task.id !== task.id,
    );
    if (task.phase === "failed" && failures.length >= 8) expire(failures[0]!);
    notify();
    if (!keep) await rm(tempDir, { recursive: true, force: true });
  }
}
function expire(job: Job) {
  clearTimeout(job.expiry);
  jobs.delete(job.task.id);
  events.emit("update", {
    userId: job.userId,
    message: { type: "transfers.removed", id: job.task.id },
  });
  if (isDownload(job.task)) {
    void rm(job.tempDir, { recursive: true, force: true })
      .then(() => releaseDownload(job.task.id))
      .catch((error) => console.error("[transfers]", error));
  } else if (job.task.files.some((f) => f.error === "remoteFileUploadFailed"))
    void discard(job).catch((error) => console.error("[transfers]", error));
}
async function discard(job: Job) {
  await rm(job.tempDir, { recursive: true, force: true });
  const host = hostStore.getWithSecret(job.task.hostId);
  if (!host || sshConnections.connectionKeyFor(host) !== job.key) return;
  const partials = job.sources.filter(
    (source, i) => source.checkpoint.created && job.task.files[i]?.status === "error",
  );
  if (!partials.length) return;
  const sftp = await sshConnections.sftp(host);
  for (const source of partials) sftp.unlink(source.checkpoint.temporary, () => {});
}
export function readyDownload(id: string, ticket: string | undefined) {
  const job = jobs.get(id);
  if (
    ticket === undefined ||
    !job ||
    job.ticket !== ticket ||
    !isDownload(job.task) ||
    job.task.phase !== "complete"
  )
    throw createError({ statusCode: 404 });
  return { path: job.sources[0]!.localPath, name: job.task.files[0]!.name };
}
