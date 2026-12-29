import { toast } from "@codex-gateway/ui/sonner";
import ensureError from "ensure-error";
import { useTransfers } from "@/stores/transfers";
export function useRemoteDownload() {
  const transfers = useTransfers();
  const { t } = useI18n();
  async function downloadFile(hostId: number, path: string, rootPath?: string) {
    try {
      await transfers.download(hostId, path, rootPath);
    } catch (error) {
      toast.error(
        t(rootPath === undefined ? "app.downloadFileFailed" : "app.downloadFolderZipFailed"),
        { description: ensureError(error).message },
      );
    }
  }
  return {
    downloadFile,
    downloadFolder: (hostId: number, rootPath: string, path: string) =>
      downloadFile(hostId, path, rootPath),
  };
}
