<script setup lang="ts">
import type { PanelPosition } from "@xyflow/vue";
import type { HTMLAttributes } from "vue";
import { cn } from "@codex-gateway/ui/utils";
import { Panel as PanelPrimitive } from "@xyflow/vue";
import { reactiveOmit } from "@vueuse/core";

interface PanelProps {
  class?: HTMLAttributes["class"];
  position?: PanelPosition;
}

const props = withDefaults(defineProps<PanelProps>(), {
  position: "top-right",
});

const delegatedProps = reactiveOmit(props, "class");
</script>

<template>
  <PanelPrimitive
    data-slot="panel"
    v-bind="delegatedProps"
    :class="cn('m-4 overflow-hidden rounded-md border bg-card p-1', props.class)"
  >
    <slot />
  </PanelPrimitive>
</template>
