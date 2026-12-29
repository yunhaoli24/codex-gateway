import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { getValidatedQuery, setResponseStatus } from "h3";
import { z } from "zod";
import type { TransferTask } from "~~/shared/transfer-task";
import { defineGatewayEventHandler } from "../../utils/gateway/http/errors";
import { requireRecord } from "../../utils/gateway/http/validation/common";
import { remoteFileSchema } from "../../utils/gateway/http/validation/remote";
import { hostStore } from "../../utils/gateway/state/hosts";
import { projectStore } from "../../utils/gateway/state/projects";
import { sshConnections } from "../../utils/gateway/infra/host-services";
import { isWithinDirectory } from "../../utils/gateway/infra/files/workspace-paths";
import { resolveUploadDirectory } from "../../utils/gateway/infra/files/workspace-uploads";
import { outsideWorkspace } from "../../utils/gateway/infra/files/workspace-zip";
import { submit } from "../../utils/gateway/transfers/tasks";
import { transferLane } from "../../utils/gateway/transfers/scheduler";

const schema = remoteFileSchema.extend({ rootPath: z.string().startsWith("/").optional() });
export default defineGatewayEventHandler(async (event) => {
  const { hostId, path, rootPath } = await getValidatedQuery(event, (input) => schema.parse(input));
  const host = requireRecord(hostStore.getWithSecret(hostId), "Host not found");
  let archive;
  if (rootPath !== undefined) {
    const project = projectStore
      .list(hostId)
      .filter((p) => isWithinDirectory(p.remotePath, rootPath))
      .sort((a, b) => b.remotePath.length - a.remotePath.length)[0];
    if (!project || !isWithinDirectory(rootPath, path)) throw outsideWorkspace();
    const sftp = await sshConnections.sftp(host);
    await resolveUploadDirectory(sftp, rootPath, path);
    archive = { project: project.remotePath, root: rootPath };
  }
  const name = (posix.basename(path) || "download") + (archive ? ".zip" : "");
  const task: TransferTask = {
    id: randomUUID(),
    hostId,
    hostName: host.name,
    scope: "",
    kind: archive ? "archive" : "download",
    destination: posix.dirname(path),
    phase: "queued",
    loaded: 0,
    total: 0,
    speed: 0,
    createdAt: Date.now(),
    files: [
      { name, path, size: 0, mimeType: null, isImage: false, status: "pending", error: null },
    ],
  };
  const dir = await mkdtemp(join(tmpdir(), "codex-gateway-download-"));
  try {
    submit(
      task,
      [join(dir, "payload")],
      dir,
      sshConnections.connectionKeyFor(host),
      transferLane(host),
      archive,
    );
    setResponseStatus(event, 202);
    return task;
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
});
