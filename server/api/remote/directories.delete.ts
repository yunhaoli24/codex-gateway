import { getValidatedQuery } from "h3";
import { z } from "zod";
import {
  defineGatewayEventHandler,
  hostLogContext,
  setGatewayRequestLogContext,
} from "../../utils/gateway/http/errors";
import { requireRecord } from "../../utils/gateway/http/validation/common";
import { deleteWorkspaceDirectory } from "../../utils/gateway/infra/files/workspace-delete";
import { isWithinDirectory } from "../../utils/gateway/infra/files/workspace-paths";
import { sshConnections } from "../../utils/gateway/infra/host-services";
import { hostStore } from "../../utils/gateway/state/hosts";
import { projectStore } from "../../utils/gateway/state/projects";

const absolutePath = z
  .string()
  .startsWith("/")
  .refine((path) => !path.includes("\0"));
const querySchema = z.object({
  hostId: z.coerce.number().int().positive(),
  rootPath: absolutePath,
  path: absolutePath,
});

export default defineGatewayEventHandler(async (event) => {
  const query = await getValidatedQuery(event, (body) => querySchema.parse(body));
  const host = requireRecord(hostStore.getWithSecret(query.hostId), "Host not found");
  setGatewayRequestLogContext(event, "remote/directories.delete", {
    ...hostLogContext(host),
    path: query.path,
  });
  const project = requireRecord(
    projectStore
      .list(host.id)
      .find((entry) => isWithinDirectory(entry.remotePath, query.rootPath)) ?? null,
    "Workspace not found",
  );

  await deleteWorkspaceDirectory(
    sshConnections,
    host,
    project.remotePath,
    query.rootPath,
    query.path,
  );
  return { deleted: true as const };
});
