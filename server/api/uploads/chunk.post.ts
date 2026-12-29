import { getValidatedQuery } from "h3";
import { defineGatewayEventHandler } from "../../utils/gateway/http/errors";
import { appendChunk, chunkQuery } from "../../utils/gateway/uploads/chunks";

export default defineGatewayEventHandler(async (event) => {
  const query = await getValidatedQuery(event, (value) => chunkQuery.parse(value));
  await appendChunk(event, query);
  return { ok: true };
});
