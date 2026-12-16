import { ref, watch } from "vue";

import { storeToRefs } from "pinia";
import type { UploadedFileRecord } from "~~/shared/types";
import { useGatewayComposerStore } from "@/stores/gateway-composer";
import { useGatewayNavigationStore } from "@/stores/gateway-navigation";
import { composerDraftKey, type ComposerDraftScope } from "@/stores/gateway-composer/draft-scope";
import type { ComposerFileReference } from "@/stores/gateway/types";

export type ComposerAttachment = UploadedFileRecord & { id: string; dataUrl?: string };

export function useComposerDraft() {
  const composer = useGatewayComposerStore();
  const navigation = useGatewayNavigationStore();
  const { selectedHostId, selectedThreadId, selectedCwd } = storeToRefs(navigation);
  const turnText = ref("");
  const attachedFiles = ref<ComposerAttachment[]>([]);
  const fileReferences = ref<ComposerFileReference[]>([]);
  let activeScope: ComposerDraftScope = { hostId: null, threadId: null, cwd: null };
  let syncingDraft = false;

  watch(
    [selectedHostId, selectedThreadId, selectedCwd],
    ([hostId, threadId, cwd]) => {
      syncingDraft = true;
      activeScope = { hostId, threadId, cwd };
      const key = composerDraftKey(activeScope);
      const draft = key === null ? undefined : composer.composerDraftsByKey[key];
      turnText.value = draft?.text ?? "";
      attachedFiles.value = [...(draft?.attachedFiles ?? [])];
      fileReferences.value = [...(draft?.fileReferences ?? [])];
      syncingDraft = false;
    },
    // Scope changes and local v-model writes are one transaction. A deferred watcher can observe
    // the new navigation scope while persisting the old textarea value and leak a draft between
    // threads, so both hydration and persistence intentionally run synchronously.
    { flush: "sync", immediate: true },
  );

  watch(
    [turnText, attachedFiles, fileReferences],
    () => {
      if (syncingDraft || composerDraftKey(activeScope) === null) {
        return;
      }
      composer.saveComposerDraft(activeScope, {
        text: turnText.value,
        attachedFiles: attachedFiles.value,
        fileReferences: fileReferences.value,
      });
    },
    { deep: true, flush: "sync" },
  );

  function clearDraft() {
    turnText.value = "";
    attachedFiles.value = [];
    fileReferences.value = [];
    composer.clearComposerDraft(activeScope);
  }

  return {
    turnText,
    attachedFiles,
    fileReferences,
    clearDraft,
  };
}
