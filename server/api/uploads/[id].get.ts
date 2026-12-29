import { getRouterParam } from "h3";
import { defineGatewayEventHandler } from "~~/server/utils/gateway/http/errors";
import { ownedJob } from "~~/server/utils/gateway/uploads/tasks";
export default defineGatewayEventHandler(
  (event) => ownedJob(getRouterParam(event, "id") ?? "").task,
);
