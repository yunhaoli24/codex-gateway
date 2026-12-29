import { randomUUID } from "node:crypto";
import { createError, getRouterParam, setCookie, getRequestProtocol } from "h3";
import { defineGatewayEventHandler } from "~~/server/utils/gateway/http/errors";
import { ownedJob } from "~~/server/utils/gateway/transfers/tasks";
import { isDownload } from "~~/shared/transfer-task";

export default defineGatewayEventHandler((event) => {
  const job = ownedJob(getRouterParam(event, "id") ?? "");
  if (!isDownload(job.task) || job.task.phase !== "complete")
    throw createError({ statusCode: 409 });
  // A native browser download cannot attach the Bearer header. Grant only
  // this immutable file, including Range retries, never the full session.
  job.ticket ??= randomUUID();
  const path = "/downloads/" + job.task.id;
  setCookie(event, "gateway-download", job.ticket, {
    path,
    httpOnly: true,
    sameSite: "strict",
    secure: getRequestProtocol(event) === "https",
    maxAge: 900,
  });
  return { path };
});
