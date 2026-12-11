<script setup lang="ts">
import { computed } from "vue";
import type { TextRange } from "./filter-projects";

const props = defineProps<{
  text: string;
  ranges?: readonly TextRange[];
}>();

const segments = computed(() => {
  const ranges = props.ranges ?? [];
  if (ranges.length === 0) return [{ text: props.text, matched: false }];

  const result: Array<{ text: string; matched: boolean }> = [];
  let cursor = 0;

  for (const range of ranges) {
    if (range.start > cursor)
      result.push({ text: props.text.slice(cursor, range.start), matched: false });
    result.push({ text: props.text.slice(range.start, range.end), matched: true });
    cursor = range.end;
  }

  if (cursor < props.text.length) result.push({ text: props.text.slice(cursor), matched: false });
  return result;
});
</script>

<template>
  <span>
    <template v-for="(segment, index) in segments" :key="index">
      <span v-if="segment.matched" class="rounded-xs bg-primary/15 text-inherit">{{
        segment.text
      }}</span>
      <template v-else>{{ segment.text }}</template>
    </template>
  </span>
</template>
