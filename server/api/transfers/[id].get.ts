import { getRouterParam } from "h3";
import { defineGatewayEventHandler } from "~~/server/utils/gateway/http/errors";
import { ownedJob } from "~~/server/utils/gateway/transfers/tasks";
export default defineGatewayEventHandler(
  (event) => ownedJob(getRouterParam(event, "id") ?? "").task,
);
