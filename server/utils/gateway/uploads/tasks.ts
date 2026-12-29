import { EventEmitter } from "@posva/event-emitter";
import { rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { createError } from "h3";
import type { UploadTask } from "~~/shared/upload-task";
import type { RealtimeServerMessage } from "~~/shared/types";
import { currentGatewayUserId } from "../state/memory";
import { sshConnections } from "../infra/host-services";
import { hostStore } from "../state/hosts";
import { transfer, type StagedFile } from "./transfer";

type Update = Extract<RealtimeServerMessage, { type: "uploads.changed" | "uploads.removed" }>;
const events = new EventEmitter<{ update: { userId: number; message: Update } }>();
interface Job {
  userId: number;
  task: UploadTask;
  sources: StagedFile[];
  tempDir: string;
  key: string;
  expiry?: NodeJS.Timeout;
}
const jobs = new Map<string, Job>();
export function subscribeUploads(userId: number, send: (message: Update) => void) {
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
export function submit(task: UploadTask, paths: string[], tempDir: string, key: string) {
  const userId = currentGatewayUserId();
  if (userId === null) throw createError({ statusCode: 401 });
  if (
    snapshot(userId).filter(
      (t) =>
        t.phase === "saving" ||
        t.phase === "retrying" ||
        t.files.some((f) => f.error === "remoteFileUploadFailed"),
    ).length >= 8
  )
    throw createError({ statusCode: 429, statusMessage: "Too many pending transfers" });
  const sources = paths.map((localPath, i) => ({
    localPath,
    checkpoint: {
      offset: 0,
      created: false,
      temporary: posix.join(
        posix.dirname(task.files[i]!.path),
        ".codex-gateway-upload-" + randomUUID() + ".tmp",
      ),
    },
  }));
  const job = { task, sources, userId, tempDir, key };
  jobs.set(task.id, job);
  start(job);
}
export function retryUpload(id: string) {
  const job = ownedJob(id);
  if (
    job.task.phase !== "failed" ||
    !job.task.files.some((f) => f.error === "remoteFileUploadFailed")
  )
    throw createError({ statusCode: 409 });
  clearTimeout(job.expiry);
  for (const file of job.task.files)
    if (file.error === "remoteFileUploadFailed") {
      file.status = "pending";
      file.error = null;
    }
  start(job);
  return job.task;
}
function start(job: Job) {
  const { task, userId } = job;
  task.phase = "saving";
  const notify = () =>
    events.emit("update", { userId, message: { type: "uploads.changed", task } });
  void run(job, notify).catch((error) => console.error("[uploads]", error));
}
async function run(job: Job, notify: () => void) {
  const { task, userId, sources, tempDir, key } = job;
  try {
    for (const [index, file] of task.files.entries()) {
      if (file.status === "pending") await transfer(task, index, sources[index]!, key, notify);
    }
  } finally {
    task.speed = 0;
    task.phase = task.files.some((file) => file.status !== "success") ? "failed" : "complete";
    const keep = task.files.some((file) => file.error === "remoteFileUploadFailed");
    job.expiry = setTimeout(() => {
      jobs.delete(task.id);
      events.emit("update", { userId, message: { type: "uploads.removed", id: task.id } });
      if (keep) void discard(job).catch((error) => console.error("[uploads]", error));
    }, 15 * 60_000);
    job.expiry.unref();
    notify();
    if (!keep) await rm(tempDir, { recursive: true, force: true });
  }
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
