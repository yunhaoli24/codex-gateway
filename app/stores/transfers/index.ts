import { toast } from "@codex-gateway/ui/sonner";
import { isDownload } from "~~/shared/transfer-task";
import { defineStore } from "pinia";
import { useSessionStorage } from "@vueuse/core";
import { nanoid } from "nanoid";
import {
  transferTaskSchema,
  type TransferTask,
  type TransferProgress,
} from "~~/shared/transfer-task";
import { uploadFiles } from "./upload";
import { gatewayApi } from "@/utils/gateway-api";
import { captureSessionEpoch } from "@/utils/session-epoch";
import { useGatewayFileWorkspaceStore } from "@/stores/file-workspace";
import { useAuthStore } from "@/stores/auth";
import { useGatewayCatalogStore } from "@/stores/gateway-catalog";

export type Transfer = Omit<TransferTask, "phase"> & {
  phase: TransferTask["phase"] | "uploading";
  localError?: string;
};
export function active(task: Transfer) {
  return task.phase !== "complete" && task.phase !== "failed";
}
export const useTransfers = defineStore("transfers", () => {
  const tasks = ref<Record<string, Transfer>>({});
  const all = computed(() => Object.values(tasks.value).sort((a, b) => b.createdAt - a.createdAt));
  const autoSave = new Set<string>();
  const { $i18n } = useNuxtApp();
  async function save(id: string) {
    const current = captureSessionEpoch();
    try {
      const { path } = await gatewayApi<{ path: string }>(`/api/transfers/${id}/save`, {
        method: "POST",
      });
      if (!current()) return;
      const link = document.createElement("a");
      link.href = path;
      link.download = tasks.value[id]?.files[0]?.name ?? "download";
      link.click();
    } catch {
      if (current()) toast.error($i18n.t("app.downloadFileFailed"));
    }
  }
  function finishDownload(task: Transfer) {
    if (active(task) || !autoSave.delete(task.id)) return;
    if (task.phase === "complete") void save(task.id);
    else toast.error($i18n.t(`app.${task.files[0]?.error ?? "downloadFileFailed"}`));
  }
  async function download(hostId: number, path: string, rootPath?: string) {
    const current = captureSessionEpoch();
    const task = transferTaskSchema.parse(
      await gatewayApi<unknown>("/api/transfers/download", {
        method: "POST",
        query: { hostId, path, rootPath },
      }),
    );
    if (!current()) return;
    // WS completion can beat the response for small files. Only this tab
    // records intent; snapshots in other tabs must never start a download.
    autoSave.add(task.id);
    tasks.value[task.id] ??= task;
    finishDownload(tasks.value[task.id]!);
  }
  const controllers = new Map<string, AbortController>();
  const auth = useAuthStore();
  // Only the tab that chose a file may insert it into a draft. Keep pending IDs, not file data.
  const pending = useSessionStorage<string[]>(
    computed(() => "uploads:" + auth.username),
    [],
  );
  function remove(id: string) {
    autoSave.delete(id);
    delete tasks.value[id];
    pending.value = pending.value.filter((key) => key !== id);
  }
  function reset() {
    for (const controller of controllers.values()) controller.abort();
    controllers.clear();
    autoSave.clear();
    tasks.value = {};
    pending.value = [];
  }
  function progress({ id, loaded, speed }: TransferProgress) {
    const task = tasks.value[id];
    if (!task || task.phase !== "saving") return;
    if (loaded !== undefined) task.loaded = loaded;
    if (speed !== undefined) task.speed = speed;
  }
  function update(task: TransferTask) {
    const prior = tasks.value[task.id];
    tasks.value[task.id] = task;
    if (isDownload(task)) finishDownload(task);
    if (task.kind !== "workspace" || active(task) || !prior || !active(prior)) return;
    const workspace = useGatewayFileWorkspaceStore();
    const { hostId, scope, destination } = task;
    const view = workspace.scopeFor(hostId, scope);
    if (!view || !task.files.some((file) => file.status === "success")) return;
    workspace.markRemoteFilesChanged(
      hostId,
      scope,
      task.files.filter((file) => file.status === "success").map((file) => file.path),
    );
    void workspace
      .setExpandedPaths(hostId, scope, [...new Set([...view.expandedPaths, destination])])
      .then(() => workspace.loadDirectory(hostId, scope, destination, true))
      .catch(() => {});
  }
  function restore(snapshot: TransferTask[]) {
    const ids = new Set(snapshot.map((task) => task.id));
    for (const id of Object.keys(tasks.value)) if (!controllers.has(id) && !ids.has(id)) remove(id);
    pending.value = pending.value.filter((id) => ids.has(id) || controllers.has(id));
    snapshot.forEach(update);
  }
  async function retry(id: string) {
    const current = captureSessionEpoch();
    const prior = tasks.value[id];
    const task = transferTaskSchema.parse(
      await gatewayApi<unknown>(`/api/transfers/${id}/retry`, { method: "POST" }),
    );
    if (!current()) return;
    if (isDownload(task)) autoSave.add(id);
    if (tasks.value[id] === prior) update(task);
    else if (tasks.value[id]) finishDownload(tasks.value[id]);
  }
  async function start(
    hostId: number,
    scope: string,
    files: File[],
    folder?: { rootPath: string; path: string },
  ) {
    const current = captureSessionEpoch();
    const id = nanoid();
    const controller = new AbortController();
    controllers.set(id, controller);
    tasks.value[id] = {
      id,
      hostId,
      scope,
      createdAt: Date.now(),
      hostName: useGatewayCatalogStore().hosts.find((h) => h.id === hostId)?.name ?? String(hostId),
      kind: folder ? "workspace" : "attachment",
      destination: folder?.path ?? "",
      phase: "uploading",
      speed: 0,
      loaded: 0,
      total: files.reduce((sum, file) => sum + file.size, 0),
      files: files.map((file) => ({
        name: file.name,
        size: file.size,
        status: "pending",
        error: null,
        mimeType: file.type,
        isImage: false,
        path: "",
      })),
    };
    if (!folder) pending.value.push(id);
    const local = tasks.value[id];
    const query = new URLSearchParams({ hostId: String(hostId), scope, ...folder });
    try {
      const result = transferTaskSchema.parse(
        await uploadFiles(
          id,
          folder ? "/api/remote/uploads?" : "/api/uploads?",
          query,
          files,
          controller.signal,
          (bytes) => {
            local.loaded = bytes;
          },
        ),
      );
      if (!current()) return;
      // WS may already have delivered completion before the HTTP acknowledgement.
      if (!tasks.value[result.id]) tasks.value[result.id] = result;
      if (!folder) pending.value.push(result.id);
      remove(id);
    } catch (error) {
      if (!current()) return;
      pending.value = pending.value.filter((key) => key !== id);
      local.phase = "failed";
      local.localError = error instanceof Error ? error.message : "Upload failed";
      throw error;
    } finally {
      controllers.delete(id);
    }
  }
  return { download, save, all, progress, update, restore, remove, reset, start, retry, pending };
});
