import { open } from "node:fs/promises";
import { createError } from "h3";
import type { SFTPWrapper } from "ssh2";
import { isMissingSftpPath } from "./remote-file-errors";
import { isWithinDirectory, realPathFor } from "./workspace-paths";

export async function resolveUploadDirectory(sftp: SFTPWrapper, root: string, path: string) {
  if (!isWithinDirectory(root, path)) throw outsideProject();
  const [realRoot, realPath] = await Promise.all([
    realPathFor(sftp, root),
    realPathFor(sftp, path),
  ]);
  if (!isWithinDirectory(realRoot, realPath)) throw outsideProject();
  return realPath;
}

export interface UploadCheckpoint {
  temporary: string;
  offset: number;
  created: boolean;
}

export async function uploadWorkspaceFile(
  sftp: SFTPWrapper,
  localPath: string,
  destination: string,
  size: number,
  checkpoint: UploadCheckpoint,
  signal: AbortSignal,
) {
  if (await pathExists(sftp, destination)) throw alreadyExists();
  const { temporary } = checkpoint;
  if (checkpoint.created) {
    const stats = await new Promise<import("ssh2").Stats | null>((resolve, reject) =>
      sftp.lstat(temporary, (error, value) => {
        if (!error) resolve(value);
        else if (isMissingSftpPath(error)) resolve(null);
        else reject(error);
      }),
    );
    if (!stats) {
      checkpoint.created = false;
      checkpoint.offset = 0;
    } else if (!stats.isFile() || stats.size < checkpoint.offset || stats.size > size)
      throw new Error("Invalid SFTP partial file");
  }
  signal.throwIfAborted();
  const handle = await new Promise<Buffer>((resolve, reject) =>
    sftp.open(temporary, checkpoint.created ? "r+" : "wx", 0o600, (error, value) =>
      error ? reject(error) : resolve(value),
    ),
  );
  checkpoint.created = true;
  const local = await open(localPath, "r");
  try {
    // Pipeline a bounded window over the existing SSH connection. Only advance the
    // checkpoint after the entire window is acknowledged: stat alone can include holes.
    const chunk = 32 * 1024;
    const buffer = Buffer.allocUnsafe(chunk * 16);
    while (checkpoint.offset < size) {
      signal.throwIfAborted();
      const start = checkpoint.offset;
      const { bytesRead } = await local.read(
        buffer,
        0,
        Math.min(buffer.length, size - start),
        start,
      );
      if (!bytesRead) throw new Error("Unexpected end of staged file");
      signal.throwIfAborted();
      const writes: Promise<void>[] = [];
      for (let i = 0; i < bytesRead; i += chunk) {
        writes.push(
          new Promise<void>((resolve, reject) =>
            sftp.write(handle, buffer, i, Math.min(chunk, bytesRead - i), start + i, (error) =>
              error ? reject(error) : resolve(),
            ),
          ),
        );
      }
      await Promise.all(writes);
      signal.throwIfAborted();
      checkpoint.offset += bytesRead;
    }
    await new Promise<void>((resolve, reject) =>
      sftp.close(handle, (error) => (error ? reject(error) : resolve())),
    );
  } finally {
    await local.close();
  }
  signal.throwIfAborted();
  // Standard rename, never the overwriting OpenSSH extension.
  try {
    await new Promise<void>((resolve, reject) =>
      sftp.rename(temporary, destination, (error) => (error ? reject(error) : resolve())),
    );
  } catch (error) {
    if (await pathExists(sftp, destination)) throw alreadyExists();
    throw error;
  }
}

async function pathExists(sftp: SFTPWrapper, path: string) {
  return new Promise<boolean>((resolve, reject) =>
    sftp.lstat(path, (error) => {
      if (!error) resolve(true);
      else if (isMissingSftpPath(error)) resolve(false);
      else reject(error);
    }),
  );
}

function outsideProject() {
  return createError({
    statusCode: 403,
    statusMessage: "Upload destination is outside the project",
  });
}

function alreadyExists() {
  return createError({
    statusCode: 409,
    statusMessage: "A file with this name already exists",
    data: { code: "remoteFileAlreadyExists" },
  });
}
