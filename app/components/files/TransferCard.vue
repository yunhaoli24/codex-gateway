<script setup lang="ts">
import { standaloneShare } from "@/stores/transfers/share-file";
import { ShareIcon, ArrowDownToLineIcon, ArrowUpFromLineIcon } from "@lucide/vue";
import { isDownload } from "~~/shared/transfer-task";
import { Progress } from "@codex-gateway/ui/progress";
import { Button } from "@codex-gateway/ui/button";
import { toast } from "@codex-gateway/ui/sonner";
import { formatBytes } from "@/utils/host-metrics";
import { active, useTransfers, type Transfer } from "@/stores/transfers";
const props = defineProps<{ state: Transfer }>();
const { t } = useI18n();
const transfers = useTransfers();
const downloading = computed(() => isDownload(props.state));
const label = computed(() => {
  const { phase, kind } = props.state;
  if (transfers.preparing.has(props.state.id)) return t("app.preparingShare");
  if (phase === "failed")
    return t(downloading.value ? "app.downloadFileFailed" : "app.remoteFileUploadFailed");
  if (downloading.value && phase === "complete") return t("app.downloadReady");
  if (downloading.value && phase === "saving")
    return t(kind === "archive" ? "app.archiving" : "app.downloading");
  return t(`app.transferPhase.${phase}`);
});
const percent = computed(() =>
  props.state.phase === "complete"
    ? 100
    : Math.min(99, Math.floor((props.state.loaded * 100) / Math.max(1, props.state.total))),
);
const succeeded = computed(() => props.state.files.filter((f) => f.status === "success").length);
async function retry() {
  try {
    await transfers.retry(props.state.id);
  } catch {
    toast.error(t(downloading.value ? "app.downloadFileFailed" : "app.remoteFileUploadFailed"));
  }
}
</script>
<template>
  <section class="min-w-0 space-y-2 border-t border-hairline py-3 text-sm">
    <div class="flex items-center justify-between gap-2">
      <span role="status" class="flex items-center gap-2 font-medium"
        ><component
          :is="downloading ? ArrowDownToLineIcon : ArrowUpFromLineIcon"
          class="size-4 text-primary"
        />{{ label }}</span
      >
      <span class="truncate text-xs text-ink-muted">{{ state.hostName }}</span>
    </div>
    <p v-if="state.destination" class="truncate text-xs text-ink-muted" :title="state.destination">
      {{ state.destination }}
    </p>
    <ul class="space-y-1">
      <li v-for="(file, index) in state.files" :key="index">
        <p class="truncate" :title="file.name">{{ file.name }}</p>
        <p v-if="file.error" class="text-xs text-destructive">{{ t(`app.${file.error}`) }}</p>
      </li>
    </ul>
    <Progress
      :model-value="percent"
      :aria-label="t(downloading ? 'app.downloadFile' : 'app.uploadFiles')"
      class="h-1.5"
    />
    <div class="flex justify-between gap-2 text-xs tabular-nums text-ink-muted">
      <span v-if="downloading && !active(state)">{{ formatBytes(state.files[0]?.size ?? 0) }}</span
      ><span v-else-if="!active(state)">{{
        t("app.fileUploadCount", { count: succeeded, total: state.files.length })
      }}</span>
      <span v-else>{{ formatBytes(state.loaded) }} / {{ formatBytes(state.total) }}</span>
      <span v-if="state.speed > 0"
        >{{ formatBytes(state.speed) }}/s ·
        {{ Math.ceil((state.total - state.loaded) / state.speed) }}s</span
      >
      <span>{{ percent }}%</span>
    </div>
    <p v-if="state.localError" role="alert" class="break-words text-destructive">
      {{ state.localError }}
    </p>
    <Button
      v-if="
        state.phase === 'failed' &&
        (downloading || state.files.some((f) => f.error === 'remoteFileUploadFailed'))
      "
      size="sm"
      variant="outline"
      @click="retry"
      >{{ t("app.retry") }}</Button
    >
    <Button
      v-if="downloading && state.phase === 'complete'"
      size="sm"
      :disabled="transfers.preparing.has(state.id)"
      @click="transfers.save(state)"
      ><component :is="standaloneShare ? ShareIcon : ArrowDownToLineIcon" class="size-4" />{{
        standaloneShare
          ? t(transfers.shareReady(state.id) ? "app.shareFile" : "app.prepareShare")
          : t("app.saveLocally")
      }}</Button
    >
  </section>
</template>
