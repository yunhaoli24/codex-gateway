<script setup lang="ts">
import type { VueFlowProps, VueFlowSlots } from "@xyflow/vue";
import { Background, VueFlow } from "@xyflow/vue";
import { computed, useAttrs } from "vue";
import "@xyflow/vue/style.css";

const props = withDefaults(defineProps<VueFlowProps>(), {
  deleteKeyCode: () => ["Backspace", "Delete"],
  fitViewOnInit: true,
  panOnDrag: false,
  panOnScroll: true,
  selectNodesOnDrag: true,
  zoomOnDoubleClick: false,
});

const slots = defineSlots<VueFlowSlots>();
const attrs = useAttrs();

// Vue Flow exposes a very large overloaded event surface. Passing that overload set through
// Reka's generic emit mapper exceeds TypeScript 6's instantiation depth. Undeclared listeners are
// native Vue fallthrough attrs. Its nullable onBeforeDelete option is normalized because Vue's
// component listener surface accepts a callback or omission, not null.
const forwarded = computed(() => {
  const { onBeforeDelete, ...flowProps } = props;
  return {
    ...flowProps,
    ...attrs,
    ...(onBeforeDelete == null ? {} : { onBeforeDelete }),
  };
});
</script>

<template>
  <VueFlow data-slot="canvas" v-bind="forwarded">
    <Background />

    <template v-if="slots['connection-line']" #connection-line="connectionLineProps">
      <slot name="connection-line" v-bind="connectionLineProps" />
    </template>

    <template v-if="slots['zoom-pane']" #zoom-pane>
      <slot name="zoom-pane" />
    </template>

    <slot />
  </VueFlow>
</template>
