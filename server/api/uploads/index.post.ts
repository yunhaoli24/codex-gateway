import { acceptUpload } from "../../utils/gateway/transfers/accept";
import { getValidatedQuery } from "h3";
import { defineGatewayEventHandler } from "../../utils/gateway/http/errors";
import { requireRecord } from "../../utils/gateway/http/validation/common";
import { uploadQuerySchema } from "../../utils/gateway/http/validation/uploads";
import { hostStore } from "../../utils/gateway/state/hosts";

export default defineGatewayEventHandler(async (event) => {
  const query = await getValidatedQuery(event, (body) => uploadQuerySchema.parse(body));
  const host = requireRecord(hostStore.getWithSecret(query.hostId), "Host not found");
  return acceptUpload(event, host, query.scope, query.batch);
});
