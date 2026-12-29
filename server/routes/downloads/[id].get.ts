import { defineEventHandler, getCookie, getRouterParam, setResponseHeaders } from "h3";
import send from "send";
import { create } from "content-disposition";
import { readyDownload } from "../../utils/gateway/transfers/tasks";

export default defineEventHandler(async (event) => {
  const { path, name } = readyDownload(
    getRouterParam(event, "id") ?? "",
    getCookie(event, "gateway-download"),
  );
  setResponseHeaders(event, {
    "content-disposition": create(name),
    "cache-control": "private, no-store",
    "content-type": "application/octet-stream",
    "x-content-type-options": "nosniff",
  });
  await new Promise<void>((resolve, reject) => {
    const { req, res } = event.node;
    res.once("close", resolve);
    res.once("finish", resolve);
    send(req, path, { cacheControl: false }).once("error", reject).pipe(res);
  });
});
