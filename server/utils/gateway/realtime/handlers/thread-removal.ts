import type { RealtimeClientMessage } from "~~/shared/types";
import { userConfigMutationService } from "../../config/user-config-mutation-service";
import { requireRecord } from "../../http/validation/common";
import { gatewayLog } from "../../logging";
import { threadBroker } from "../../runtime/broker";
import { threadRemovalEvents } from "../../runtime/thread-removal-events";
import { threadRuntimeStatusHub } from "../../runtime/thread-runtime-status-hub";
import { gatewayEventStore } from "../../state/gateway-events";
import { hostStore } from "../../state/hosts";
import { remoteHosts, requiredGatewayUserId } from "../../state/remote-hosts";
import { runtimeConfigStore } from "../../state/runtime-config";
import { threadMetadataStore } from "../../state/thread-metadata";
import { threadSnapshotStore } from "../../state/thread-snapshots";
import { threadTimelinePageStore } from "../../state/thread-timeline-pages";
import { sendRealtimePeerMessage, type RealtimePeer } from "../peer-state";

export async function removeThread(
  peer: RealtimePeer,
  request: Extract<RealtimeClientMessage, { type: "thread.archive" | "thread.delete" }>,
) {
  const { hostId, threadId, requestId } = request;
  const host = requireRecord(hostStore.getWithSecret(hostId), "Host not found");
  const mode = request.type === "thread.archive" ? "archive" : "delete";
  const remoteKey = await threadBroker.removeThread(host, threadId, mode);
  if (remoteKey === null) {
    removeAliasProjection(hostId, threadId);
  } else {
    threadSnapshotStore.deleteThread(remoteKey, threadId);
    threadTimelinePageStore.deleteThread(remoteKey, threadId);
    gatewayEventStore.deleteThread(remoteKey, threadId);
    remoteHosts.forEachAlias(remoteKey, (aliasHostId) =>
      removeAliasProjection(aliasHostId, threadId),
    );
  }
  sendRealtimePeerMessage(peer, { type: "thread.removal.accepted", hostId, threadId, requestId });
}

function removeAliasProjection(hostId: number, threadId: string) {
  const userId = requiredGatewayUserId();
  threadMetadataStore.delete(hostId, threadId);
  threadRuntimeStatusHub.publish(userId, { hostId, threadId, status: "idle", turnId: null });
  const pins = runtimeConfigStore.export().pinnedThreads;
  const remaining = pins.filter((pin) => pin.hostId !== hostId || pin.threadId !== threadId);
  if (remaining.length !== pins.length) {
    try {
      userConfigMutationService.commit(userId, () =>
        runtimeConfigStore.replacePinnedThreads(remaining),
      );
    } catch (error: unknown) {
      // Codex has already removed the thread. Still invalidate browser projections.
      gatewayLog("warn", "gateway", "failed to remove pin for removed thread", {
        userId,
        hostId,
        threadId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  threadRemovalEvents.publish(userId, hostId, threadId);
}
