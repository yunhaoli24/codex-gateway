import { batchIdSchema } from "../../utils/gateway/http/validation/uploads";
import { posix } from "node:path";
import { z } from "zod";
import { acceptUpload } from "../../utils/gateway/transfers/accept";
import { createError, getValidatedQuery } from "h3";
import { defineGatewayEventHandler } from "../../utils/gateway/http/errors";
import { requireRecord } from "../../utils/gateway/http/validation/common";
import { remoteFileSchema } from "../../utils/gateway/http/validation/remote";
import { sshConnections } from "../../utils/gateway/infra/host-services";
import { isWithinDirectory } from "../../utils/gateway/infra/files/workspace-paths";
import { resolveUploadDirectory } from "../../utils/gateway/infra/files/workspace-uploads";
import { hostStore } from "../../utils/gateway/state/hosts";
import { projectStore } from "../../utils/gateway/state/projects";

const querySchema = remoteFileSchema.extend({
  batch: batchIdSchema.optional(),
  scope: z.string().max(1024).default(""),
  rootPath: remoteFileSchema.shape.path,
});

export default defineGatewayEventHandler(async (event) => {
  const query = await getValidatedQuery(event, (value) => querySchema.parse(value));
  const host = requireRecord(hostStore.getWithSecret(query.hostId), "Host not found");
  const project = projectStore
    .list(host.id)
    .filter((project) => isWithinDirectory(project.remotePath, query.rootPath))
    .sort(
      (left, right) =>
        posix.normalize(right.remotePath).length - posix.normalize(left.remotePath).length,
    )[0];
  if (!project || !isWithinDirectory(query.rootPath, query.path)) {
    throw createError({
      statusCode: 403,
      statusMessage: "Upload destination is outside the project",
    });
  }
  const sftp = await sshConnections.sftp(host);
  const directory = await resolveUploadDirectory(sftp, project.remotePath, query.path);
  return acceptUpload(event, host, query.scope, query.batch, directory);
});
