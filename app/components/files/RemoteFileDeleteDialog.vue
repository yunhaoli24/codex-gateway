<script setup lang="ts">
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@codex-gateway/ui/alert-dialog";
import { Button } from "@codex-gateway/ui/button";
import type { RemoteDeleteTarget } from "@/stores/file-workspace/types";

defineProps<{
  target: RemoteDeleteTarget | null;
  deleting: boolean;
}>();

const emit = defineEmits<{
  cancel: [];
  confirm: [];
}>();
</script>

<template>
  <AlertDialog :open="target !== null" @update:open="(value) => !value && emit('cancel')">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>
          {{ $t(target?.type === "directory" ? "app.deleteFolderTitle" : "app.deleteFileTitle") }}
        </AlertDialogTitle>
        <AlertDialogDescription class="space-y-2">
          <span class="block">
            {{
              $t(
                target?.type === "directory"
                  ? "app.deleteFolderDescription"
                  : "app.deleteFileDescription",
              )
            }}
          </span>
          <code
            class="block max-h-28 overflow-auto break-all rounded-md bg-canvas-soft p-3 text-xs"
          >
            {{ target?.path }}
          </code>
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel :disabled="deleting" @click="emit('cancel')">
          {{ $t("app.cancelFileDelete") }}
        </AlertDialogCancel>
        <Button type="button" variant="destructive" :disabled="deleting" @click="emit('confirm')">
          {{ $t("app.confirmDeleteFile") }}
        </Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
