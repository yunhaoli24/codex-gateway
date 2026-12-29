import { takeBatch } from "./chunks";
import { transferLane } from "./scheduler";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import type { H3Event } from "h3";
import { createError, setResponseStatus } from "h3";
import type { TransferTask } from "~~/shared/transfer-task";
import { streamMultipartUploads } from "../http/multipart-uploads";
import { remoteFiles, sshConnections } from "../infra/host-services";
import type { HostWithSecret } from "../infra/ssh/ssh-types";
import { submit } from "./tasks";

export async function acceptUpload(
  event: H3Event,
  host: HostWithSecret,
  scope: string,
  batch?: string,
  directory?: string,
) {
  const staged = batch !== undefined ? await takeBatch(batch) : undefined;
  const tempDir = staged?.tempDir ?? (await mkdtemp(join(tmpdir(), "codex-gateway-upload-")));
  try {
    const parts = staged?.parts ?? (await streamMultipartUploads(event, tempDir));
    if (!parts.length) throw createError({ statusCode: 400, statusMessage: "Missing files" });
    const task: TransferTask = {
      id: randomUUID(),
      scope,
      hostId: host.id,
      hostName: host.name,
      kind: directory === undefined ? "attachment" : "workspace",
      destination: directory ?? "",
      createdAt: Date.now(),
      phase: "saving",
      loaded: 0,
      speed: 0,
      total: parts.reduce((sum, part) => sum + part.size, 0),
      files: [],
    };
    for (const { originalName: name, mimeType, size } of parts) {
      const target = directory ?? (await remoteFiles.createUploadDirectory(host));
      task.files.push({
        path: posix.join(target, name),
        name,
        size,
        mimeType,
        isImage: mimeType?.startsWith("image/") ?? false,
        status: "pending",
        error: null,
      });
    }
    submit(
      task,
      parts.map((file) => file.localPath),
      tempDir,
      sshConnections.connectionKeyFor(host),
      transferLane(host),
    );
    setResponseStatus(event, 202);
    return task;
  } catch (error) {
    await rm(tempDir, { recursive: true, force: true });
    throw error;
  }
}
