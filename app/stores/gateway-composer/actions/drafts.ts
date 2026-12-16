import { useGatewayComposerStore } from "@/stores/gateway-composer";
import type { ComposerDraft } from "@/stores/gateway/types";
import { composerDraftKey, type ComposerDraftScope } from "../draft-scope";

export function createComposerActions() {
  return {
    saveComposerDraft(scope: ComposerDraftScope, draft: ComposerDraft) {
      const composer = useGatewayComposerStore();
      const key = composerDraftKey(scope);
      if (key === null) return;
      composer.composerDraftsByKey = {
        ...composer.composerDraftsByKey,
        [key]: {
          text: draft.text,
          attachedFiles: [...draft.attachedFiles],
          fileReferences: [...draft.fileReferences],
        },
      };
    },

    clearComposerDraft(scope: ComposerDraftScope) {
      const composer = useGatewayComposerStore();
      const key = composerDraftKey(scope);
      if (key === null) return;
      const { [key]: _removed, ...drafts } = composer.composerDraftsByKey;
      composer.composerDraftsByKey = drafts;
    },
  };
}
