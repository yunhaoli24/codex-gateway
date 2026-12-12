<script setup lang="ts">
import type { ConnectionLineProps } from "@xyflow/vue";
import { computed } from "vue";

const props = defineProps<ConnectionLineProps>();

const HALF = 0.5;

const pathD = computed(() => {
  const { fromX, fromY, toX, toY } = props;
  const controlX1 = fromX + (toX - fromX) * HALF;
  const controlX2 = fromX + (toX - fromX) * HALF;
  return `M${fromX},${fromY} C ${controlX1},${fromY} ${controlX2},${toY} ${toX},${toY}`;
});
</script>

<template>
  <g>
    <path class="animated" fill="none" stroke="var(--color-ring)" :stroke-width="1" :d="pathD" />

    <circle
      :cx="toX"
      :cy="toY"
      fill="#fff"
      :r="3"
      stroke="var(--color-ring)"
      :stroke-width="1"
    />
  </g>
</template>
