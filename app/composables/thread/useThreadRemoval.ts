import { computed, ref } from "vue";
import { removeThread } from "@/stores/gateway-navigation/actions/thread-removal";

export interface ThreadRemovalTarget {
  hostId: number;
  threadId: string;
  title: string;
}

export function useThreadRemoval() {
  const target = ref<(ThreadRemovalTarget & { mode: "archive" | "delete" }) | null>(null);
  const submitting = ref(false);
  const open = computed({
    get: () => target.value !== null,
    set: (value) => {
      if (!value && !submitting.value) target.value = null;
    },
  });

  async function submitRemoval() {
    if (target.value === null || submitting.value) return;
    submitting.value = true;
    try {
      await removeThread(target.value.hostId, target.value.threadId, target.value.mode);
      target.value = null;
    } catch {
      // The realtime request reports the sanitized failure through the global Sonner handler.
    } finally {
      submitting.value = false;
    }
  }

  return {
    target,
    submitting,
    open,
    submitRemoval,
    startArchive: (thread: ThreadRemovalTarget) => {
      target.value = { ...thread, mode: "archive" };
    },
    startDelete: (thread: ThreadRemovalTarget) => {
      target.value = { ...thread, mode: "delete" };
    },
  };
}
