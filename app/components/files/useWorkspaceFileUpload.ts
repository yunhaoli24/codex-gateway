import { computed, ref, toValue, type MaybeRefOrGetter } from "vue";
import { toast } from "@codex-gateway/ui/sonner";
import { useTransfers, active } from "@/stores/transfers";
export function useWorkspaceFileUpload(options: {
  hostId: MaybeRefOrGetter<number>;
  threadId: MaybeRefOrGetter<string>;
  rootPath: MaybeRefOrGetter<string>;
}) {
  const { t } = useI18n();

  const transfers = useTransfers();
  const input = ref<HTMLInputElement>();
  const progressOpen = ref(false);
  const state = computed(
    () =>
      transfers.all.find(
        (task) =>
          task.kind === "workspace" &&
          task.hostId === toValue(options.hostId) &&
          task.scope === toValue(options.threadId),
      ) ?? null,
  );
  const uploading = computed(() => state.value !== null && active(state.value));
  let pickerDestination = "";
  function openPicker(path: string) {
    if (uploading.value) return;
    pickerDestination = path;
    input.value?.click();
  }

  function picked(event: Event) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    void upload(Array.from(target.files ?? []), pickerDestination);
    target.value = "";
  }

  async function upload(files: File[], path: string) {
    if (uploading.value || files.length === 0 || path === "") return;
    if (files.some((file) => Boolean(file.webkitRelativePath))) {
      toast.error(t("app.uploadFilesOnly"));
      return;
    }
    const hostId = toValue(options.hostId);
    const threadId = toValue(options.threadId);
    const rootPath = toValue(options.rootPath);

    progressOpen.value = true;
    try {
      await transfers.start(hostId, threadId, files, { rootPath, path });
    } catch (error) {
      if (error instanceof Error) toast.error(error.message);
    }
  }
  return { input, uploading, state, progressOpen, openPicker, picked, upload };
}
