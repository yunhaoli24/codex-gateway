import { posix } from "node:path";
import { createError } from "h3";
import { remoteLoginShellCommand } from "../ssh/remote-command";
import { shellQuote } from "../ssh/shell";
import type { SshConnectionPool } from "../ssh/ssh-connection";
import type { HostWithSecret } from "../ssh/ssh-types";
import { classifyRemoteDirectoryError } from "./remote-file-errors";
import { isWithinDirectory, realPathFor } from "./workspace-paths";

export async function deleteWorkspaceDirectory(
  ssh: SshConnectionPool,
  host: HostWithSecret,
  projectPath: string,
  rootPath: string,
  path: string,
) {
  const root = posix.resolve(rootPath);
  const target = posix.resolve(path);
  if (target === root || !isWithinDirectory(root, target)) throw outsideWorkspace();

  const parent = posix.dirname(target);
  const sftp = await ssh.sftp(host);
  const resolveDirectory = (directory: string) =>
    realPathFor(sftp, directory).catch((error: unknown) => {
      throw classifyRemoteDirectoryError(error, directory, directory);
    });
  const [realProject, realRoot, realParent] = await Promise.all([
    resolveDirectory(projectPath),
    resolveDirectory(root),
    resolveDirectory(parent),
  ]);
  if (!isWithinDirectory(realProject, realRoot) || !isWithinDirectory(realRoot, realParent)) {
    throw outsideWorkspace();
  }

  // Pin the working directory before deleting by basename. rm handles recursion on the host
  // and removes symlinks as entries, avoiding a round trip per child and traversal through links.
  const entry = shellQuote(`./${posix.basename(target)}`);
  const command = `
cd -P ${shellQuote(realParent)} || exit 43
[ "$(pwd -P; printf .)" = ${shellQuote(`${realParent}\n.`)} ] || exit 43
if [ -L ${entry} ]; then exec rm -f -- ${entry}; fi
[ -d ${entry} ] || exit 44
exec rm -rf -- ${entry}
`;
  const result = await ssh.exec(host, remoteLoginShellCommand(command), { timeoutMs: 120_000 });
  if (result.code === 43) throw outsideWorkspace();
  if (result.code === 44) {
    throw createError({ statusCode: 404, statusMessage: "Remote folder no longer exists" });
  }
  if (result.code !== 0) {
    throw new Error(result.stderr.trim() || "Unable to delete remote folder");
  }
}

function outsideWorkspace() {
  return createError({
    statusCode: 403,
    statusMessage: "Only folders inside the workspace can be deleted",
  });
}
