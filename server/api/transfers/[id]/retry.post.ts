import { getRouterParam } from "h3";
import { defineGatewayEventHandler } from "~~/server/utils/gateway/http/errors";
import { retryTransfer } from "~~/server/utils/gateway/transfers/tasks";
export default defineGatewayEventHandler((event) =>
  retryTransfer(getRouterParam(event, "id") ?? ""),
);
