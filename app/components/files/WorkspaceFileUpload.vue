<script setup lang="ts">
import { Loader2Icon, UploadIcon, XIcon, ArrowUpFromLineIcon } from "@lucide/vue";
import { Button } from "@codex-gateway/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@codex-gateway/ui/popover";
import { useTransfers, active, type Transfer } from "@/stores/transfers";
import TransferCard from "./TransferCard.vue";
const props = defineProps<{
  state?: Transfer | null;
  uploading?: boolean;
  path?: string;
  global?: boolean;
}>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ select: [] }>();
const { t } = useI18n();
const store = useTransfers();
const list = computed(() => (props.global ? store.all : props.state ? [props.state] : []));
const count = computed(() => store.all.filter(active).length);
function activate() {
  if (props.global || props.state) open.value = !open.value;
  else emit("select");
}
</script>
<template>
  <Popover v-model:open="open">
    <PopoverAnchor as-child>
      <Button v-if="global" variant="ghost" class="w-full justify-start gap-3" @click="activate"
        ><ArrowUpFromLineIcon class="size-4" />{{ t("app.transferCenter")
        }}<span v-if="count" class="ml-auto text-primary">{{ count }}</span></Button
      >
      <Button
        v-else
        variant="ghost"
        size="icon-sm"
        class="relative shrink-0"
        :disabled="!path"
        :aria-label="t('app.uploadFiles')"
        :aria-expanded="open"
        aria-haspopup="dialog"
        @click="activate"
      >
        <Loader2Icon v-if="uploading" class="size-3.5 animate-spin text-primary" />
        <UploadIcon v-else class="size-3.5" />
        <span
          v-if="state?.phase === 'failed'"
          class="absolute right-1 top-1 size-1.5 rounded-full bg-destructive"
        />
      </Button>
    </PopoverAnchor>
    <PopoverContent
      v-if="global || state"
      align="end"
      class="max-h-[var(--reka-popover-content-available-height)] w-[min(24rem,calc(100vw-2rem))] gap-3 overflow-y-auto rounded-xl border border-hairline bg-canvas p-4 text-sm shadow-xl"
      data-testid="workspace-upload-progress"
      @open-auto-focus.prevent
    >
      <div class="flex items-center justify-between">
        <strong>{{ t("app.transferCenter") }}</strong>
        <Button variant="ghost" size="icon-sm" :aria-label="t('app.close')" @click="open = false"
          ><XIcon class="size-4"
        /></Button>
      </div>
      <p v-if="!list.length" class="text-ink-muted">{{ t("app.noTransfers") }}</p>
      <TransferCard v-for="task in list" :key="task.id" :state="task" />
      <Button
        v-if="!global && !uploading"
        variant="outline"
        size="sm"
        class="w-full"
        @click="emit('select')"
      >
        <UploadIcon class="size-3.5" />
        {{ t("app.selectUploadFiles") }}
      </Button>
    </PopoverContent>
  </Popover>
</template>
