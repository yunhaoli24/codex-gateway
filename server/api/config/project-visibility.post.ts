import { readValidatedBody } from "h3";
import { z } from "zod";
import { userConfigMutationService } from "../../utils/gateway/config/user-config-mutation-service";
import { defineGatewayConfigMutationHandler } from "../../utils/gateway/http/config-mutation";
import { projectVisibilitySchema } from "../../utils/gateway/http/validation/config";
import { requireRecord } from "../../utils/gateway/http/validation/common";
import { hostStore } from "../../utils/gateway/state/hosts";
import { currentGatewayMemoryState } from "../../utils/gateway/state/memory";
import { runtimeConfigStore } from "../../utils/gateway/state/runtime-config";

const schema = projectVisibilitySchema.extend({ hidden: z.boolean() });

export default defineGatewayConfigMutationHandler(async (event) => {
  const input = await readValidatedBody(event, (body) => schema.parse(body));
  requireRecord(hostStore.get(input.hostId), "Host not found");
  return userConfigMutationService.commit(event.context.auth!.user.id, () => {
    const state = currentGatewayMemoryState();
    state.hiddenProjects = state.hiddenProjects.filter(
      (project) => project.hostId !== input.hostId || project.cwd !== input.cwd,
    );
    if (input.hidden) state.hiddenProjects.push({ hostId: input.hostId, cwd: input.cwd });
    return runtimeConfigStore.export();
  });
});
