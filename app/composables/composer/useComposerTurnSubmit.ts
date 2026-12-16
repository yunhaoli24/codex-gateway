import { computed, ref, type Ref } from "vue";

import type { ComposerTurnOptions, UploadedFileRecord } from "~~/shared/types";
import type { ComposerAttachment } from "./useComposerDraft";
import type { ComposerFileReference } from "@/stores/gateway/types";
import { useGatewayBootstrapStore } from "@/stores/gateway-bootstrap";
import { useGatewayComposerStore } from "@/stores/gateway-composer";
import { useGatewayThreadViewStore } from "@/stores/gateway-thread-view";
import { useGatewayThreadTurnsStore } from "@/stores/gateway-thread-turns";
import { useGatewayNavigationStore } from "@/stores/gateway-navigation";
import { buildThreadCollaborationMode } from "@/utils/thread-collaboration-mode";
import { captureSessionEpoch } from "@/utils/session-epoch";
import { messageFromError } from "@/stores/gateway/thread-utils/identity";

export function useComposerTurnSubmit(input: {
  turnText: Ref<string>;
  attachedFiles: Ref<ComposerAttachment[]>;
  fileReferences: Ref<ComposerFileReference[]>;
  clearDraft: () => void;
  selectedTurnOptions: () => ComposerTurnOptions;
  collaborationModel: Ref<string>;
  selectedEffort: Ref<string>;
  fileReferencesLabel: Ref<string>;
}) {
  const gateway = useGatewayBootstrapStore();
  const composer = useGatewayComposerStore();
  const threadView = useGatewayThreadViewStore();
  const threadTurns = useGatewayThreadTurnsStore();
  const navigation = useGatewayNavigationStore();
  const interruptingTurn = ref(false);
  const startingThread = ref(false);
  const planModeActive = computed(() => composer.selectedThreadCollaborationMode === "plan");
  const hasComposerInput = computed(() =>
    Boolean(input.turnText.value.trim() || input.attachedFiles.value.length),
  );

  async function activatePlanMode() {
    if (await saveCollaborationMode("plan")) input.turnText.value = "";
  }

  async function deactivatePlanMode() {
    await saveCollaborationMode("default");
  }

  async function startNewThread() {
    input.clearDraft();
    await threadView.startThread(input.selectedTurnOptions());
  }

  async function submitTurn() {
    if (startingThread.value) return;
    const text = input.turnText.value.trim();
    if (!text && !input.attachedFiles.value.length) return;
    const hostId = navigation.selectedHostId;
    const cwd = navigation.selectedCwd;
    let threadId = navigation.selectedThreadId;
    if (hostId === null || (threadId === null && (cwd === null || cwd === ""))) return;
    const sessionIsCurrent = captureSessionEpoch();
    const creatingThread = threadId === null;
    if (planModeActive.value) {
      composer.dismissLatestSelectedPlanPrompt();
    }
    const files = [...input.attachedFiles.value];
    // Composer chips also carry UI-only ids. Send only upload metadata through the validated
    // transport; the server registers the same record for both a new turn and a steer.
    const remoteFiles = files
      .filter((file) => !file.isImage)
      .map(({ name, path, mimeType, size, isImage }) => ({ name, path, mimeType, size, isImage }));
    const attachedImages = files.filter((file) => file.isImage);
    const fileReferences = [...input.fileReferences.value];
    const references = fileReferences.map(({ type, path, name }) => ({
      type,
      path,
      name,
    }));
    const collaborationMode = composer.selectedThreadSettings.collaborationMode ?? undefined;
    // Creating a thread changes the draft/settings scope synchronously. Capture the entire first
    // message before that transition, including attachments and explicit new-thread settings.
    const options: ComposerTurnOptions = {
      ...input.selectedTurnOptions(),
      collaborationMode,
      images: attachedImages.map((file) =>
        file.dataUrl !== undefined && file.dataUrl !== ""
          ? { url: file.dataUrl, detail: "auto" as const }
          : { path: file.path, detail: "auto" as const },
      ),
      files: remoteFiles,
      references,
    };
    const message = messageWithFileReferences(text, remoteFiles, input.fileReferencesLabel.value);
    if (creatingThread) startingThread.value = true;
    try {
      if (creatingThread) {
        threadId = await threadView.startThread(options, { hostId, cwd });
        if (
          !sessionIsCurrent() ||
          threadId === null ||
          navigation.selectedHostId !== hostId ||
          navigation.selectedThreadId !== threadId
        )
          return;
        composer.clearComposerDraft({ hostId, cwd, threadId: null });
      }
      input.clearDraft();
      // Creation already applied the permission preset. Turn/start inherits it from Codex.
      const accepted = await threadTurns.sendTurn(
        message,
        creatingThread ? { ...options, approvalPolicy: undefined } : options,
      );
      if (
        !accepted &&
        creatingThread &&
        sessionIsCurrent() &&
        navigation.selectedHostId === hostId &&
        navigation.selectedThreadId === threadId &&
        !hasComposerInput.value &&
        input.fileReferences.value.length === 0
      ) {
        // A failed first turn can be retried in the already-created thread without losing its
        // draft or creating another conversation. Never overwrite input in a different scope.
        input.turnText.value = text;
        input.attachedFiles.value = files;
        input.fileReferences.value = fileReferences;
      }
    } catch (error: unknown) {
      if (sessionIsCurrent()) {
        gateway.setError(
          messageFromError(error, gateway.t("app.sendMessageFailed"), gateway.errorLabels),
          {
            hostId,
            cwd,
            threadId,
          },
        );
      }
    } finally {
      if (creatingThread) startingThread.value = false;
    }
  }

  async function interruptTurn() {
    if (interruptingTurn.value) {
      return;
    }
    interruptingTurn.value = true;
    try {
      await threadTurns.interruptActiveTurn();
    } finally {
      interruptingTurn.value = false;
    }
  }

  async function saveCollaborationMode(mode: "default" | "plan") {
    const collaborationMode = buildThreadCollaborationMode({
      mode,
      modelCandidates: [input.collaborationModel.value],
      effort: input.selectedEffort.value === "default" ? null : input.selectedEffort.value,
    });
    if (collaborationMode === null) {
      gateway.setError(gateway.t("app.planModeModelUnavailable"));
      return false;
    }
    // The strip reflects the app-server's accepted next-turn settings. A local-only mode flag can
    // diverge from Codex during thread hydration, which was the regression fixed here.
    return composer.saveSelectedThreadSettings({ collaborationMode });
  }

  return {
    planModeActive,
    hasComposerInput,
    interruptingTurn,
    startingThread,
    activatePlanMode,
    deactivatePlanMode,
    startNewThread,
    submitTurn,
    interruptTurn,
  };
}

function messageWithFileReferences(text: string, remoteFiles: UploadedFileRecord[], label: string) {
  const fileReferences = remoteFiles.map((file) => `- ${file.name}: ${file.path}`);
  return fileReferences.length
    ? `${text}${text ? "\n\n" : ""}${label}\n${fileReferences.join("\n")}`
    : text;
}
