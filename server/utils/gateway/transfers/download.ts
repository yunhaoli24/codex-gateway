import { open } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import type { SFTPWrapper, Stats } from "ssh2";
import type { TransferTask } from "~~/shared/transfer-task";
import type { StagedFile } from "./transfer";
import type { UploadMonitor } from "../infra/ssh/ssh-upload-progress";
import { transferWindow } from "../infra/ssh/sftp-window";
import { openWorkspaceZip } from "../infra/files/workspace-zip";

const GiB = 1024 ** 3;
const reservations = new Map<string, number>();
export class DownloadLimit extends Error {
  constructor(readonly code: "downloadTooLarge" | "downloadCacheFull") {
    super(code);
  }
}
let reserved = 0;
export function releaseDownload(id: string) {
  reserved -= reservations.get(id) ?? 0;
  reservations.delete(id);
}
function reserve(id: string, size: number) {
  if (size > GiB) throw new DownloadLimit("downloadTooLarge");
  const next = reserved - (reservations.get(id) ?? 0) + size;
  if (next > 4 * GiB) throw new DownloadLimit("downloadCacheFull");
  reserved = next;
  reservations.set(id, size);
}
function metadata(sftp: SFTPWrapper, handle: Buffer) {
  return new Promise<Stats>((resolve, reject) =>
    sftp.fstat(handle, (error, stats) => (error ? reject(error) : resolve(stats))),
  );
}

export async function download(
  sftp: SFTPWrapper,
  task: TransferTask,
  source: StagedFile,
  monitor: UploadMonitor,
  notify: () => void,
) {
  const file = task.files[0]!;
  const { signal } = monitor;
  if (source.archive) {
    // Compressed output size is unknown. Charge the actual ZIP bytes before writing.
    source.checkpoint.offset = task.loaded = task.total = 0;
    monitor.phase("archive");
    monitor.track(() => source.checkpoint.offset);
    const stream = await openWorkspaceZip(
      sftp,
      source.archive.project,
      source.archive.root,
      file.path,
      signal,
      (bytes, total) => {
        signal.throwIfAborted();
        source.checkpoint.offset = bytes;
        if (task.total !== total) {
          task.total = total;
          notify();
        }
      },
    );
    signal.throwIfAborted();
    const local = await open(source.localPath, "w", 0o600);
    try {
      let size = 0;
      await pipeline(
        stream,
        async function* (chunks: AsyncIterable<Buffer>) {
          for await (const chunk of chunks) {
            signal.throwIfAborted();
            size += chunk.length;
            reserve(task.id, size);
            yield chunk;
          }
        },
        local.createWriteStream(),
        { signal },
      );
      file.size = size;
    } finally {
      await local.close();
    }
    return;
  }
  const handle = await new Promise<Buffer>((resolve, reject) =>
    sftp.open(file.path, "r", (error, value) => (error ? reject(error) : resolve(value))),
  );
  const stats = await metadata(sftp, handle);
  signal.throwIfAborted();
  if (!stats.isFile()) throw new Error("Expected a regular file");
  const resume = source.mtime === stats.mtime && file.size === stats.size;
  if (!resume) source.checkpoint.offset = 0;
  reserve(task.id, stats.size);
  file.size = task.total = stats.size;
  source.resumeOffset = task.loaded = source.checkpoint.offset;
  notify();
  monitor.phase("read");
  monitor.track(() => source.checkpoint.offset);
  const local = await open(source.localPath, resume ? "r+" : "w", 0o600);
  try {
    source.mtime = stats.mtime;
    await transferWindow("read", local, sftp, handle, file.size, source.checkpoint, signal);
    const end = await metadata(sftp, handle);
    signal.throwIfAborted();
    if (end.size !== stats.size || end.mtime !== stats.mtime) {
      source.mtime = undefined;
      throw new Error("Remote file changed while downloading");
    }
  } finally {
    await local.close();
  }
}
