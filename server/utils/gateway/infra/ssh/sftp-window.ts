import type { FileHandle } from "node:fs/promises";
import type { SFTPWrapper } from "ssh2";

const block = 32 * 1024;
export async function transferWindow(
  direction: "read" | "write",
  local: FileHandle,
  sftp: SFTPWrapper,
  handle: Buffer,
  size: number,
  checkpoint: { offset: number },
  signal: AbortSignal,
) {
  let next = checkpoint.offset;
  let stopped = false;
  const acknowledged = new Map<number, number>();
  async function worker() {
    const buffer = Buffer.allocUnsafe(block);
    while (!stopped && next < size) {
      signal.throwIfAborted();
      const start = next;
      const length = Math.min(block, size - start);
      next += length;
      if (direction === "write") {
        const { bytesRead } = await local.read(buffer, 0, length, start);
        if (bytesRead !== length) throw new Error("Unexpected end of staged file");
        if (stopped) return;
        signal.throwIfAborted();
        await new Promise<void>((resolve, reject) =>
          sftp.write(handle, buffer, 0, length, start, (error) =>
            error ? reject(error) : resolve(),
          ),
        );
      } else {
        let read = 0;
        while (read < length) {
          signal.throwIfAborted();
          if (stopped) return;
          const count = await new Promise<number>((resolve, reject) =>
            sftp.read(handle, buffer, read, length - read, start + read, (error, n) =>
              error ? reject(error) : resolve(n),
            ),
          );
          if (!count) throw new Error("Unexpected end of remote file");
          read += count;
        }
        if (stopped) return;
        signal.throwIfAborted();
        const { bytesWritten } = await local.write(buffer, 0, length, start);
        if (bytesWritten !== length) throw new Error("Incomplete local write");
      }
      if (stopped) return;
      signal.throwIfAborted();
      // A later write can extend the remote file across a hole. Only the
      // contiguous prefix is safe to skip when opening a replacement channel.
      acknowledged.set(start, start + length);
      while (acknowledged.has(checkpoint.offset)) {
        const offset = checkpoint.offset;
        checkpoint.offset = acknowledged.get(offset)!;
        acknowledged.delete(offset);
      }
    }
  }
  try {
    await Promise.all(
      Array.from({ length: Math.min(16, Math.ceil((size - next) / block)) }, worker),
    );
  } finally {
    stopped = true;
  }
}
