import { toast } from "@codex-gateway/ui/sonner";
import { gatewayApi } from "@/utils/gateway-api";
import { prepareShare, ShareUnavailable, standaloneShare } from "./share-file";
import type { Transfer } from "./index";

export function useDownloadSave() {
  const { $i18n } = useNuxtApp();
  const preparing = reactive(new Set<string>());
  const ready = shallowReactive(new Map<string, Awaited<ReturnType<typeof prepareShare>>>());
  const requests = new Map<string, AbortController>();
  function release(id: string) {
    requests.get(id)?.abort();
    requests.delete(id);
    preparing.delete(id);
    if (ready.has(id)) {
      toast.dismiss(id);
      void ready.get(id)?.dispose();
      ready.delete(id);
    }
  }
  function reset() {
    for (const id of [...requests.keys(), ...ready.keys()]) release(id);
  }
  async function share(id: string) {
    const entry = ready.get(id);
    if (!entry) return;
    try {
      // Web Share needs a fresh tap: no cookie request or disk IO before share().
      await navigator.share({ files: [entry.file] });
      if (ready.get(id) === entry) release(id);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        toast.error($i18n.t("app.shareUnavailable"));
    }
  }
  async function save(task: Transfer) {
    const { id } = task;
    const file = task.files[0];
    if (!file || requests.has(id)) return;
    if (ready.has(id)) return share(id);
    const controller = new AbortController();
    requests.set(id, controller);
    const { signal } = controller;
    try {
      if (standaloneShare) preparing.add(id);
      const { path } = await gatewayApi<{ path: string }>(`/api/transfers/${id}/save`, {
        method: "POST",
        signal,
      });
      signal.throwIfAborted();
      if (!standaloneShare) {
        const link = document.createElement("a");
        link.href = path;
        link.download = file.name;
        link.click();
        return;
      }
      const entry = await prepareShare(path, file.name, file.size, signal);
      if (signal.aborted) {
        void entry.dispose();
        return;
      }
      ready.set(id, entry);
      toast.success($i18n.t("app.downloadReady"), {
        id,
        description: file.name,
        action: { label: $i18n.t("app.shareFile"), onClick: () => void share(id) },
      });
    } catch (error) {
      if (!signal.aborted)
        toast.error(
          $i18n.t(
            error instanceof ShareUnavailable ? "app.shareUnavailable" : "app.downloadFileFailed",
          ),
        );
    } finally {
      if (requests.get(id) === controller) {
        requests.delete(id);
        preparing.delete(id);
      }
    }
  }
  return { save, release, reset, ready, preparing };
}
