import { readValidatedBody } from "h3";
import { requireRecord } from "../../utils/gateway/http/validation/common";
import { projectCreateSchema } from "../../utils/gateway/http/validation/hosts-projects";
import { hostStore } from "../../utils/gateway/state/hosts";
import { projectStore } from "../../utils/gateway/state/projects";
import { userConfigMutationService } from "../../utils/gateway/config/user-config-mutation-service";
import { currentGatewayMemoryState } from "../../utils/gateway/state/memory";
import { defineGatewayConfigMutationHandler } from "../../utils/gateway/http/config-mutation";

export default defineGatewayConfigMutationHandler(async (event) => {
  const input = await readValidatedBody(event, (body) => projectCreateSchema.parse(body));
  requireRecord(hostStore.get(input.hostId), "Host not found");
  return userConfigMutationService.commit(event.context.auth!.user.id, () => {
    const state = currentGatewayMemoryState();
    state.hiddenProjects = state.hiddenProjects.filter(
      (project) => project.hostId !== input.hostId || project.cwd !== input.remotePath,
    );
    return projectStore.create(input);
  });
});
