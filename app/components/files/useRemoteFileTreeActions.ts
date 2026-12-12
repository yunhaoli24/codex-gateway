import { useClipboard } from "@vueuse/core";
import { ref, toValue, type MaybeRefOrGetter } from "vue";
import { toast } from "@codex-gateway/ui/sonner";
import ensureError from "ensure-error";
import { useGatewayFileWorkspaceStore } from "@/stores/file-workspace";
import type { RemoteDeleteTarget } from "@/stores/file-workspace/types";
import { gatewayErrorMessage } from "@/utils/gateway-error";
import { downloadRemoteFile, downloadRemoteFolder } from "@/utils/remote-file-transport";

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

  async function downloadFile(path: string) {
    try {
      const blob = await downloadRemoteFile(toValue(options.hostId), path);
      saveBlob(blob, fileName(path));
    } catch (error) {
      toast.error(t("app.downloadFileFailed"), { description: errorMessage(error) });
    }
  }

  async function downloadFolder(path: string) {
    try {
      const blob = await downloadRemoteFolder(
        toValue(options.hostId),
        toValue(options.rootPath),
        path,
      );
      saveBlob(blob, `${fileName(path)}.zip`);
    } catch (error) {
      toast.error(t("app.downloadFolderZipFailed"), { description: errorMessage(error) });
    }
  }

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
    downloadFile,
    downloadFolder,
    requestDelete,
    cancelDelete,
    confirmDelete,
  };
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function fileName(path: string) {
  return (
    path
      .split("/")
      .filter((part) => part !== "")
      .pop() ?? "download"
  );
}

function errorMessage(error: unknown) {
  return ensureError(error).message;
}
