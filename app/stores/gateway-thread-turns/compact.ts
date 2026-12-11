import { useGatewayBootstrapStore } from "@/stores/gateway-bootstrap";
import { useGatewayNavigationStore } from "@/stores/gateway-navigation";
import { useGatewayRealtimeStore } from "@/stores/gateway-realtime";
import { expectThreadCompactAccepted } from "@/stores/gateway-realtime/response-parsers";
import { errorMessageLabels, messageFromError } from "@/stores/gateway/thread-utils/identity";
import type { Translate } from "./types";

export async function compactSelectedThread(t: Translate) {
  const navigation = useGatewayNavigationStore();
  const hostId = navigation.selectedHostId;
  const threadId = navigation.selectedThreadId;
  if (hostId === null || threadId === null) return false;
  const gateway = useGatewayBootstrapStore();
  gateway.clearError();
  try {
    await useGatewayRealtimeStore().request(
      (requestId) => ({ type: "thread.compact.start", requestId, hostId, threadId }),
      expectThreadCompactAccepted,
    );
    return true;
  } catch (error: unknown) {
    gateway.setError(messageFromError(error, t("app.compactFailed"), errorMessageLabels(t)), {
      hostId,
      threadId,
    });
    return false;
  }
}
