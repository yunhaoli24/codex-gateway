<script setup lang="ts">
import { Button } from "@codex-gateway/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@codex-gateway/ui/dialog";

defineProps<{ open: boolean; title: string; submitting: boolean; permanent: boolean }>();
const emit = defineEmits<{ "update:open": [open: boolean]; submit: [] }>();
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent data-testid="remove-thread-dialog" class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{{ $t(permanent ? "app.deleteThread" : "app.archiveThread") }}</DialogTitle>
        <DialogDescription>{{
          $t(permanent ? "app.deleteThreadDescription" : "app.archiveThreadDescription", { title })
        }}</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline" :disabled="submitting" @click="emit('update:open', false)">
          {{ $t("app.cancel") }}
        </Button>
        <Button
          data-testid="remove-thread-submit"
          variant="destructive"
          :disabled="submitting"
          @click="emit('submit')"
        >
          {{ $t(permanent ? "app.deleteThread" : "app.archiveThread") }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
