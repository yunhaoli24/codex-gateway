import { useGatewayConfigStore } from "@/stores/gateway-config";
import { useGatewayNavigationStore } from "@/stores/gateway-navigation";
import { useGatewayRealtimeStore } from "@/stores/gateway-realtime";
import { useGatewayThreadActivityStore } from "@/stores/gateway-thread-activity";
import { useGatewayThreadViewStore } from "@/stores/gateway-thread-view";
import { useGatewayThreadRuntimeStore } from "@/stores/gateway-thread-runtime";
import { removeThreadView } from "@/stores/gateway/thread-open/thread-view-cache";
import { beginViewTransition, syncSelectedRoute } from "@/stores/gateway/thread-open/view-state";
import { pinnedKey } from "@/stores/gateway/thread-utils/identity";
import { captureSessionEpoch } from "@/utils/session-epoch";

export function applyThreadRemoved(hostId: number, threadId: string) {
  const navigation = useGatewayNavigationStore();
  const views = useGatewayThreadViewStore();
  const key = pinnedKey(hostId, threadId);
  if (
    navigation.lastOpenThread.hostId === hostId &&
    navigation.lastOpenThread.threadId === threadId
  ) {
    navigation.rememberOpenThread({ hostId, cwd: navigation.lastOpenThread.cwd, threadId: null });
  }
  if (navigation.selectedHostId === hostId) {
    navigation.threadListEpoch += 1;
    navigation.threads = navigation.threads.filter((thread) => thread.id !== threadId);
    if (navigation.selectedThreadId === threadId) {
      beginViewTransition();
      navigation.selectedThreadId = null;
      views.resetCurrentView();
      navigation.rememberOpenThread({ hostId, cwd: navigation.selectedCwd, threadId: null });
      syncSelectedRoute();
    }
  }
  removeThreadView(hostId, threadId);
  views.closeSubAgentPanel({ hostId, threadId });
  useGatewayRealtimeStore().closeThreadEvents(hostId, threadId);
  const activity = useGatewayThreadActivityStore();
  delete activity.summariesByKey[key];
  activity.observedRunningThreadKeys = activity.observedRunningThreadKeys.filter(
    (item) => item !== key,
  );
  const runtime = useGatewayThreadRuntimeStore();
  runtime.runningThreadKeys = runtime.runningThreadKeys.filter((item) => item !== key);
  runtime.unviewedCompletedThreadKeys = runtime.unviewedCompletedThreadKeys.filter(
    (item) => item !== key,
  );
  delete runtime.threadStatuses[key];
  delete runtime.activeTurnIdsByThreadKey[key];
  delete runtime.activeTerminalProcessByThreadKey[key];
  delete runtime.threadTokenUsageByKey[key];
  const config = useGatewayConfigStore();
  config.gatewayConfig.pinnedThreads = config.gatewayConfig.pinnedThreads.filter(
    (thread) => thread.hostId !== hostId || thread.threadId !== threadId,
  );
}

export async function removeThread(hostId: number, threadId: string, mode: "archive" | "delete") {
  const sessionIsCurrent = captureSessionEpoch();
  await useGatewayRealtimeStore().request(
    (requestId) => ({
      type: mode === "archive" ? "thread.archive" : "thread.delete",
      requestId,
      hostId,
      threadId,
    }),
    { errorMode: "notify" },
  );
  if (sessionIsCurrent()) applyThreadRemoved(hostId, threadId);
}
