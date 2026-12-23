import { toast } from "@codex-gateway/ui/sonner";
import ensureError from "ensure-error";
import { downloadRemoteFile, downloadRemoteFolder } from "@/utils/remote-file-transport";

export function useRemoteDownload() {
  const { t } = useI18n();
  async function downloadFile(hostId: number, path: string) {
    try {
      const blob = await downloadRemoteFile(hostId, path);
      saveBlob(blob, fileName(path));
    } catch (error) {
      toast.error(t("app.downloadFileFailed"), { description: ensureError(error).message });
    }
  }

  async function downloadFolder(hostId: number, rootPath: string, path: string) {
    try {
      const blob = await downloadRemoteFolder(hostId, rootPath, path);
      saveBlob(blob, `${fileName(path)}.zip`);
    } catch (error) {
      toast.error(t("app.downloadFolderZipFailed"), { description: ensureError(error).message });
    }
  }
  return { downloadFile, downloadFolder };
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
