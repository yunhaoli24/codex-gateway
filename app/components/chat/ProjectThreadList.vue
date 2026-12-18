<script setup lang="ts">
import {
  ArchiveIcon,
  Clock3Icon,
  FolderIcon,
  MessageSquareTextIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "@lucide/vue";
import { storeToRefs } from "pinia";
import { computed } from "vue";
import { Button } from "@codex-gateway/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@codex-gateway/ui/context-menu";
import { useLongPressContextMenu } from "@/composables/interactions/useLongPressContextMenu";
import { useThreadRemoval } from "@/composables/thread/useThreadRemoval";
import ThreadRemovalDialog from "@/components/thread/ThreadRemovalDialog.vue";
import { useGatewayCatalogStore } from "@/stores/gateway-catalog";
import { projectForDirectory } from "@/stores/gateway-catalog/selectors";
import { useGatewayNavigationStore } from "@/stores/gateway-navigation";
import { useGatewayThreadViewStore } from "@/stores/gateway-thread-view";
import { titleForThread } from "@/stores/gateway/thread-utils/identity";
import type { GatewayThread } from "~~/shared/types";

const catalog = useGatewayCatalogStore();
const navigation = useGatewayNavigationStore();
const threadView = useGatewayThreadViewStore();
const removal = useThreadRemoval();
const { t } = useI18n();
const { projects } = storeToRefs(catalog);
const { selectedHostId, selectedCwd, selectedThreadId, threads } = storeToRefs(navigation);
const { currentThread, loading } = storeToRefs(threadView);
const selectedProject = computed(() =>
  projectForDirectory(projects.value, selectedHostId.value, selectedCwd.value),
);
const { longPressTriggered, longPressContextMenuHandlers } = useLongPressContextMenu();

const sortedThreads = computed(() => {
  return [...threads.value].sort(
    (a, b) => Number(b.recencyAt || b.updatedAt || 0) - Number(a.recencyAt || a.updatedAt || 0),
  );
});

function titleFor(thread: GatewayThread) {
  if (String(thread.id) === String(selectedThreadId.value) && currentThread.value) {
    return titleForThread({ ...thread, ...currentThread.value });
  }
  return titleForThread(thread);
}

function formatDate(seconds?: number | null) {
  if (!seconds) return "";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(seconds * 1000));
}

function openThread(threadId: string) {
  if (longPressTriggered.value) {
    return;
  }
  void threadView.openThread(threadId, {
    hostId: selectedHostId.value ?? undefined,
    cwd: selectedCwd.value,
  });
}
</script>

<template>
  <section data-testid="project-thread-list" class="mx-auto w-full max-w-4xl">
    <div
      class="mb-8 flex flex-col items-start justify-between gap-4 border-b border-hairline pb-5 sm:flex-row"
    >
      <div class="min-w-0">
        <div class="mb-2 flex items-center gap-2 text-sm text-ink-muted">
          <FolderIcon class="size-4" />
          {{ t("app.projectThreads") }}
        </div>
        <h2 class="truncate text-2xl font-semibold text-ink">{{ selectedProject?.name }}</h2>
        <p class="mt-2 truncate text-sm text-ink-muted">{{ selectedProject?.remotePath }}</p>
        <p class="mt-4 max-w-2xl text-[0.9375rem] leading-7 text-ink-secondary">
          {{ t("app.projectThreadsHint") }}
        </p>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          :disabled="loading"
          @click="navigation.listThreads('')"
        >
          <RefreshCwIcon class="size-4" />
          {{ t("app.refresh") }}
        </Button>
        <Button size="sm" @click="threadView.startThread()">
          <PlusIcon class="size-4" />
          {{ t("app.newThread") }}
        </Button>
      </div>
    </div>

    <div v-if="sortedThreads.length" class="space-y-2">
      <ContextMenu v-for="thread in sortedThreads" :key="thread.id">
        <ContextMenuTrigger as-child>
          <div
            :data-testid="`project-thread-card-${thread.id}`"
            v-bind="longPressContextMenuHandlers"
            class="group flex min-w-0 flex-col rounded-lg border border-hairline hover:bg-canvas-soft sm:flex-row sm:items-center"
          >
            <Button
              variant="ghost"
              :data-testid="`project-thread-row-${thread.id}`"
              class="h-auto min-w-0 flex-1 items-start justify-start gap-3 whitespace-normal px-4 py-3 text-left font-normal"
              @click="openThread(String(thread.id))"
            >
              <MessageSquareTextIcon class="mt-1 size-4 shrink-0 text-ink-muted" />
              <span class="min-w-0">
                <span class="line-clamp-2 text-[0.9375rem] leading-6 text-ink">{{
                  titleFor(thread)
                }}</span>
                <span class="mt-1 flex items-center gap-2 text-xs text-ink-faint">
                  <Clock3Icon class="size-3.5" />
                  {{ formatDate(thread.recencyAt || thread.updatedAt) }}
                </span>
              </span>
            </Button>
            <div
              class="flex shrink-0 flex-wrap items-center justify-end gap-1 px-3 pb-3 sm:py-3 sm:pl-0"
            >
              <Button
                variant="ghost"
                size="sm"
                :data-testid="`project-thread-archive-${thread.id}`"
                @click="
                  removal.startArchive({
                    hostId: thread.hostId,
                    threadId: thread.id,
                    title: titleFor(thread),
                  })
                "
              >
                <ArchiveIcon class="size-4" />
                {{ t("app.archiveThread") }}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                class="text-destructive hover:text-destructive"
                :data-testid="`project-thread-delete-${thread.id}`"
                @click="
                  removal.startDelete({
                    hostId: thread.hostId,
                    threadId: thread.id,
                    title: titleFor(thread),
                  })
                "
              >
                <Trash2Icon class="size-4" />
                {{ t("app.deleteThread") }}
              </Button>
            </div>
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent class="w-40">
          <ContextMenuItem @select="navigation.setThreadPinned(String(thread.id), !thread.pinned)">
            {{ thread.pinned ? t("app.unpinThread") : t("app.pinThread") }}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    </div>

    <div v-else class="rounded-2xl bg-canvas-soft px-5 py-4 text-[0.9375rem] leading-7 text-ink">
      {{ loading ? t("app.thinking") : t("app.noProjectThreads") }}
    </div>
    <ThreadRemovalDialog
      v-model:open="removal.open.value"
      :title="removal.target.value?.title ?? ''"
      :submitting="removal.submitting.value"
      :permanent="removal.target.value?.mode === 'delete'"
      @submit="removal.submitRemoval"
    />
  </section>
</template>
