import { getRouterParam } from "h3";
import { defineGatewayEventHandler } from "~~/server/utils/gateway/http/errors";
import { retryUpload } from "~~/server/utils/gateway/uploads/tasks";
export default defineGatewayEventHandler((event) => retryUpload(getRouterParam(event, "id") ?? ""));
