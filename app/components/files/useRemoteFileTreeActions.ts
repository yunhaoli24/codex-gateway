import { useClipboard } from "@vueuse/core";
import { ref, toValue, type MaybeRefOrGetter } from "vue";
import { toast } from "@codex-gateway/ui/sonner";
import ensureError from "ensure-error";
import { useGatewayFileWorkspaceStore } from "@/stores/file-workspace";
import type { RemoteDeleteTarget } from "@/stores/file-workspace/types";
import { gatewayErrorMessage } from "@/utils/gateway-error";
import { useRemoteDownload } from "@/composables/files/useRemoteDownload";

export function useRemoteFileTreeActions(options: {
  hostId: MaybeRefOrGetter<number>;
  threadId: MaybeRefOrGetter<string>;
  rootPath: MaybeRefOrGetter<string>;
  onDeleted: (target: RemoteDeleteTarget) => void;
}) {
  const { t } = useI18n();
  const fileWorkspace = useGatewayFileWorkspaceStore();
  const { copy } = useClipboard();
  const pendingDelete = ref<(RemoteDeleteTarget & ReturnType<typeof workspaceScope>) | null>(null);
  const deleting = ref(false);

  async function copyAbsolutePath(path: string) {
    try {
      await copy(path);
      toast.success(t("app.absolutePathCopied"));
    } catch (error) {
      toast.error(t("app.copyAbsolutePathFailed"), { description: errorMessage(error) });
    }
  }

  const { downloadFile, downloadFolder } = useRemoteDownload();

  function requestDelete(target: RemoteDeleteTarget) {
    pendingDelete.value = { ...target, ...workspaceScope() };
  }

  function workspaceScope() {
    return {
      hostId: toValue(options.hostId),
      threadId: toValue(options.threadId),
      rootPath: toValue(options.rootPath),
    };
  }

  function cancelDelete() {
    if (!deleting.value) pendingDelete.value = null;
  }

  async function confirmDelete() {
    const target = pendingDelete.value;
    if (target === null || deleting.value) return;
    const { hostId, threadId, rootPath } = target;
    const current = workspaceScope();
    if (
      hostId !== current.hostId ||
      threadId !== current.threadId ||
      rootPath !== current.rootPath
    ) {
      cancelDelete();
      return;
    }
    deleting.value = true;
    const folder = target.type === "directory";
    try {
      await fileWorkspace.deleteEntry(hostId, threadId, rootPath, target);
      pendingDelete.value = null;
      if (
        hostId === toValue(options.hostId) &&
        threadId === toValue(options.threadId) &&
        rootPath === toValue(options.rootPath)
      ) {
        options.onDeleted(target);
      }
      toast.success(t(folder ? "app.folderDeleteSucceeded" : "app.fileDeleteSucceeded"));
    } catch (error) {
      const title = t(folder ? "app.deleteFolderFailed" : "app.deleteFileFailed");
      toast.error(title, { description: gatewayErrorMessage(error, title) });
    } finally {
      deleting.value = false;
    }
  }

  return {
    pendingDelete,
    deleting,
    copyAbsolutePath,
    downloadFile: (path: string) => downloadFile(toValue(options.hostId), path),
    downloadFolder: (path: string) =>
      downloadFolder(toValue(options.hostId), toValue(options.rootPath), path),
    requestDelete,
    cancelDelete,
    confirmDelete,
  };
}

function errorMessage(error: unknown) {
  return ensureError(error).message;
}
