<script setup lang="ts">
import type { HTMLAttributes } from "vue";
import { cn } from "@codex-gateway/ui/utils";
import { NodeToolbar, Position } from "@xyflow/vue";
import { reactiveOmit } from "@vueuse/core";

const props = withDefaults(
  defineProps<{
    class?: HTMLAttributes["class"];
    position?: Position;
  }>(),
  {
    position: Position.Bottom,
  },
);

const delegatedProps = reactiveOmit(props, "class");
</script>

<template>
  <NodeToolbar
    data-slot="toolbar"
    v-bind="delegatedProps"
    :class="cn('flex items-center gap-1 rounded-sm border bg-background p-1.5', props.class)"
  >
    <slot />
  </NodeToolbar>
</template>
