<script setup lang="ts">
import { FolderIcon, SearchIcon, XIcon } from "@lucide/vue";
import { Button } from "@codex-gateway/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@codex-gateway/ui/input-group";
import { Kbd } from "@codex-gateway/ui/kbd";
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from "vue";
import type { HostRecord, ProjectRecord } from "~~/shared/types";
import SidebarScrollArea from "../SidebarScrollArea.vue";
import { selectedRowClass } from "../sidebar-utils";
import HighlightedText from "./HighlightedText.vue";
import { searchProjects } from "./filter-projects";

const props = defineProps<{
  hosts: readonly HostRecord[];
  projects: readonly ProjectRecord[];
  selectedHostId: number | null;
  selectedCwd: string | null;
}>();

const emit = defineEmits<{
  select: [project: ProjectRecord];
  addProject: [host: HostRecord];
}>();

const query = defineModel<string>({ default: "" });
const { t } = useI18n();
const listboxId = `sidebar-project-search-${useId()}`;
const searchRoot = ref<HTMLElement | null>(null);
const selectedIndex = ref(0);
const shortcutLabel = ref("Ctrl K");
const hasQuery = computed(() => query.value.trim() !== "");
const results = computed(() => searchProjects(query.value, props.projects, props.hosts));
const selectedHost = computed(
  () => props.hosts.find((host) => host.id === props.selectedHostId) ?? null,
);
const activeResult = computed(() => results.value[selectedIndex.value] ?? null);

watch(query, () => {
  selectedIndex.value = 0;
});

watch(results, () => {
  selectedIndex.value = Math.min(selectedIndex.value, Math.max(0, results.value.length - 1));
});

onMounted(() => {
  window.addEventListener("keydown", handleGlobalShortcut);
  if (/Mac|iPhone|iPad|iPod/u.test(navigator.platform)) shortcutLabel.value = "⌘K";
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleGlobalShortcut);
});

function optionId(index: number) {
  return `${listboxId}-option-${index}`;
}

function focusSearch() {
  searchRoot.value?.querySelector<HTMLInputElement>("input")?.focus();
}

function handleGlobalShortcut(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.shiftKey) return;
  if (!(event.metaKey || event.ctrlKey) || event.key.toLocaleLowerCase() !== "k") return;
  if (isEditableTarget(event.target)) return;
  event.preventDefault();
  focusSearch();
}

function isEditableTarget(target: EventTarget | null) {
  const element = target instanceof HTMLElement ? target : null;
  return Boolean(element?.isContentEditable || element?.closest("input, textarea, select"));
}

function clearSearch() {
  query.value = "";
  focusSearch();
}

function choose(result: (typeof results.value)[number] | null) {
  if (!result) return;
  query.value = "";
  emit("select", result.project);
}

function handleInputKeydown(event: KeyboardEvent) {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    if (results.value.length === 0) return;
    event.preventDefault();
    const delta = event.key === "ArrowDown" ? 1 : -1;
    selectedIndex.value =
      (selectedIndex.value + delta + results.value.length) % results.value.length;
    return;
  }

  if (event.key === "Home" || event.key === "End") {
    if (results.value.length === 0) return;
    event.preventDefault();
    selectedIndex.value = event.key === "Home" ? 0 : results.value.length - 1;
    return;
  }

  if (event.key === "Enter") {
    if (!activeResult.value) return;
    event.preventDefault();
    choose(activeResult.value);
    return;
  }

  if (event.key === "Escape" && hasQuery.value) {
    event.preventDefault();
    clearSearch();
  }
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div ref="searchRoot" class="shrink-0 px-3 pt-3">
      <InputGroup class="h-10 rounded-lg">
        <InputGroupAddon class="pl-3">
          <SearchIcon class="size-4 shrink-0 opacity-60" />
        </InputGroupAddon>
        <InputGroupInput
          v-model="query"
          data-testid="project-search-input"
          type="text"
          inputmode="search"
          autocomplete="off"
          spellcheck="false"
          enterkeyhint="go"
          class="h-10 text-sm"
          role="combobox"
          :aria-label="t('app.searchProjects')"
          :aria-expanded="hasQuery"
          :aria-controls="results.length ? listboxId : undefined"
          :aria-activedescendant="activeResult ? optionId(selectedIndex) : undefined"
          :placeholder="t('app.searchProjectsPlaceholder')"
          @keydown="handleInputKeydown"
        />
        <InputGroupAddon align="inline-end" class="pr-2">
          <InputGroupButton
            v-if="hasQuery"
            size="icon-xs"
            data-testid="project-search-clear"
            :aria-label="t('app.clearSearch')"
            @click="clearSearch"
          >
            <XIcon class="size-3.5" />
          </InputGroupButton>
          <Kbd v-else class="hidden sm:inline-flex">{{ shortcutLabel }}</Kbd>
        </InputGroupAddon>
      </InputGroup>
    </div>

    <div class="mt-2 flex min-h-0 flex-1 overflow-hidden px-3 pb-3">
      <SidebarScrollArea>
        <div
          v-if="hasQuery"
          class="min-w-0 max-w-full space-y-1 overflow-hidden pr-1"
          data-testid="project-search-results"
        >
          <p class="px-2 pb-1 text-xs text-ink-muted">
            {{ t("app.projectSearchResults", { count: results.length }) }}
          </p>

          <div v-if="results.length" :id="listboxId" role="listbox" class="space-y-1">
            <Button
              v-for="(result, index) in results"
              :id="optionId(index)"
              :key="`${result.project.hostId}:${result.project.remotePath}`"
              type="button"
              variant="ghost"
              role="option"
              :aria-selected="index === selectedIndex"
              :aria-current="
                result.project.hostId === selectedHostId &&
                result.project.remotePath === selectedCwd
                  ? 'true'
                  : undefined
              "
              :data-testid="`project-search-result-${result.project.remotePath}`"
              :class="[
                'h-auto w-full min-w-0 justify-start gap-2.5 overflow-hidden rounded-lg px-2.5 py-2 text-left font-normal hover:bg-surface',
                selectedRowClass(index === selectedIndex),
              ]"
              @mouseenter="selectedIndex = index"
              @focus="selectedIndex = index"
              @click="choose(result)"
            >
              <FolderIcon class="mt-0.5 size-4 shrink-0 text-ink-muted" />
              <span class="min-w-0 flex-1 overflow-hidden">
                <span class="flex min-w-0 items-center gap-2">
                  <HighlightedText
                    :text="result.project.name"
                    :ranges="result.nameRanges"
                    class="block min-w-0 flex-1 truncate text-sm font-medium text-ink"
                  />
                  <span
                    class="max-w-24 shrink-0 truncate rounded-sm bg-canvas px-1.5 py-0.5 text-[0.625rem] text-ink-muted"
                    :title="result.host.name"
                    >{{ result.host.name }}</span
                  >
                </span>
                <HighlightedText
                  :text="result.project.remotePath"
                  :ranges="result.pathRanges"
                  class="mt-0.5 block min-w-0 truncate text-xs text-ink-faint"
                  :title="result.project.remotePath"
                />
              </span>
            </Button>
          </div>

          <div
            v-else
            class="rounded-lg border border-hairline bg-surface px-3 py-4"
            data-testid="project-search-empty"
          >
            <p class="text-sm font-medium text-ink">{{ t("app.noMatchingProjects") }}</p>
            <p class="mt-1 text-xs leading-5 text-ink-muted">{{ t("app.searchProjectsHint") }}</p>
            <Button
              v-if="selectedHost"
              type="button"
              variant="secondary"
              size="sm"
              class="mt-3"
              @click="emit('addProject', selectedHost)"
            >
              {{ t("app.addProject") }}
            </Button>
          </div>

          <p class="sr-only" aria-live="polite">
            {{ t("app.projectSearchResults", { count: results.length }) }}
          </p>
        </div>

        <div v-else class="min-w-0 max-w-full space-y-4 overflow-hidden pr-1">
          <slot />
        </div>
      </SidebarScrollArea>
    </div>
  </div>
</template>
