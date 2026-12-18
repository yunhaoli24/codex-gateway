import { useGatewayNavigationStore } from "@/stores/gateway-navigation";
import { useThreadRemoval } from "@/composables/thread/useThreadRemoval";
import { titleForThread } from "@/stores/gateway/thread-utils/identity";
import type { SidebarThreadRow } from "../sidebar-types";

export function useSidebarRemoval() {
  const removal = useThreadRemoval();

  function startRemoval(thread: SidebarThreadRow, mode: "archive" | "delete") {
    const hostId =
      "hostId" in thread ? Number(thread.hostId) : useGatewayNavigationStore().selectedHostId;
    const threadId = "threadId" in thread ? String(thread.threadId) : String(thread.id);
    if (hostId === null || !threadId) return;
    const input = { hostId, threadId, title: titleForThread(thread) };
    if (mode === "archive") removal.startArchive(input);
    else removal.startDelete(input);
  }

  return {
    ...removal,
    startArchive: (thread: SidebarThreadRow) => startRemoval(thread, "archive"),
    startDelete: (thread: SidebarThreadRow) => startRemoval(thread, "delete"),
  };
}
