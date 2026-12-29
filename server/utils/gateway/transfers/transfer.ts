import { download, DownloadLimit } from "./download";
import { setTimeout as delay } from "node:timers/promises";
import { posix } from "node:path";
import type { SFTPWrapper } from "ssh2";
import { isDownload, type TransferTask } from "~~/shared/transfer-task";
import { hostStore } from "../state/hosts";
import { sshConnections } from "../infra/host-services";
import { isTransientSftpTransferError } from "../infra/ssh/ssh-transfer";
import { withSftpUploadProgress } from "../infra/ssh/ssh-upload-progress";
import {
  resolveUploadDirectory,
  uploadWorkspaceFile,
  type UploadCheckpoint,
} from "../infra/files/workspace-uploads";
import { gatewayLog } from "../logging";

export interface StagedFile {
  localPath: string;
  retries: number;
  archive?: { project: string; root: string };
  resumeOffset?: number;
  mtime?: number;
  checkpoint: UploadCheckpoint;
}

export async function transfer(
  task: TransferTask,
  index: number,
  source: StagedFile,
  key: string,
  notify: () => void,
  progress: (loaded: number, speed: number) => void,
) {
  const file = task.files[index]!;
  const previous = task.files.reduce(
    (sum, item) => sum + (item.status === "success" ? item.size : 0),
    0,
  );
  const started = Date.now();
  const initialOffset = source.checkpoint.offset;
  let resumeOffset = initialOffset;
  for (let attempt = 0; ; attempt++) {
    let channel: SFTPWrapper | undefined;
    try {
      const host = hostStore.getWithSecret(task.hostId);
      if (!host || sshConnections.connectionKeyFor(host) !== key)
        throw new Error("Transfer host changed");
      resumeOffset = source.checkpoint.offset;
      task.phase = "saving";
      task.loaded = previous + source.checkpoint.offset;
      task.speed = 0;
      notify();
      let last = Date.now();
      // A stalled transfer must not close the shared file tree/daemon channel.
      await withSftpUploadProgress(
        host,
        file.size,
        () => channel?.end(),
        async (monitor) => {
          const client = await sshConnections.connect(host);
          monitor.signal.throwIfAborted();
          const sftp = await new Promise<SFTPWrapper>((resolve, reject) =>
            client.sftp((error, result) => (error ? reject(error) : resolve(result))),
          );
          if (monitor.signal.aborted) {
            sftp.end();
            return;
          }
          channel = sftp;
          if (isDownload(task)) {
            await download(sftp, task, source, monitor, notify);
            return;
          }
          const directory = posix.dirname(file.path);
          if ((await resolveUploadDirectory(sftp, directory, directory)) !== directory)
            throw new Error("Upload directory changed");
          monitor.phase("write");
          monitor.track(() => source.checkpoint.offset);
          await uploadWorkspaceFile(
            sftp,
            source.localPath,
            file.path,
            file.size,
            source.checkpoint,
            monitor.signal,
          );
        },
        ({ bytes }) => {
          const now = Date.now();
          progress(
            previous + bytes,
            Math.max(
              0,
              Math.round(((previous + bytes - task.loaded) * 1000) / Math.max(1, now - last)),
            ),
          );
          last = now;
        },
        1000,
        isDownload(task) ? "download" : "upload",
      );
      if (isDownload(task)) resumeOffset = source.resumeOffset ?? 0;
      const durationMs = Math.max(1, Date.now() - started);
      gatewayLog("info", "gateway-ssh", "file transfer completed", {
        taskId: task.id,
        hostId: task.hostId,
        hostName: task.hostName,
        kind: task.kind,
        index,
        bytes: file.size,
        durationMs,
        averageBytesPerSecond: Math.round(
          ((file.size - Math.min(initialOffset, resumeOffset)) * 1000) / durationMs,
        ),
        retries: source.retries,
        resumeOffset,
      });
      file.status = "success";
      file.error = null;
      return;
    } catch (error) {
      const duplicate = error instanceof Error && "statusCode" in error && error.statusCode === 409;
      const retry = attempt < 3 && isTransientSftpTransferError(error);
      gatewayLog("warn", "gateway-ssh", "file transfer failed", {
        hostId: task.hostId,
        taskId: task.id,
        index,
        attempt,
        retry,
        offset: source.checkpoint.offset,
        reason: error instanceof Error ? error.message : "SFTP failure",
      });
      if (!retry) {
        file.status = "error";
        file.error =
          error instanceof DownloadLimit
            ? error.code
            : isDownload(task)
              ? task.kind === "archive"
                ? "downloadFolderZipFailed"
                : "downloadFileFailed"
              : duplicate
                ? "remoteFileAlreadyExists"
                : "remoteFileUploadFailed";
        if (duplicate && source.checkpoint.created)
          await new Promise<void>((resolve) => {
            if (channel) channel.unlink(source.checkpoint.temporary, () => resolve());
            else resolve();
          });
        return;
      }
      task.phase = "retrying";
      task.speed = 0;
      notify();
    } finally {
      channel?.end();
    }
    source.retries++;
    await delay(2000 * 2 ** attempt);
  }
}
