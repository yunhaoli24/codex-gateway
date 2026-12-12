<script setup lang="ts">
import type { EdgeProps } from "@xyflow/vue";
import { BaseEdge, getBezierPath } from "@xyflow/vue";
import { computed } from "vue";

const props = defineProps<EdgeProps>();

const path = computed(() => {
  const [edgePath] = getBezierPath({
    sourceX: props.sourceX,
    sourceY: props.sourceY,
    sourcePosition: props.sourcePosition,
    targetX: props.targetX,
    targetY: props.targetY,
    targetPosition: props.targetPosition,
  });
  return edgePath;
});
</script>

<template>
  <g v-if="path">
    <BaseEdge :id="props.id" :marker-end="markerEnd" :path="path" :style="style" />
    <circle fill="var(--primary)" r="4">
      <animateMotion dur="2s" :path="path" repeatCount="indefinite" />
    </circle>
  </g>
</template>
