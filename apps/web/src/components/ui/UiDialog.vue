<script setup lang="ts">
import { X } from '@lucide/vue';
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from 'reka-ui';

interface UiDialogProps {
  open?: boolean;
  title: string;
  description?: string;
}

withDefaults(defineProps<UiDialogProps>(), {
  open: undefined,
  description: undefined,
});

const emit = defineEmits<{
  'update:open': [open: boolean];
}>();
</script>

<template>
  <DialogRoot :open="open" @update:open="emit('update:open', $event)">
    <DialogTrigger v-if="$slots.trigger" as-child>
      <slot name="trigger" />
    </DialogTrigger>

    <DialogPortal>
      <DialogOverlay class="ui-dialog__overlay" />
      <DialogContent class="ui-dialog__content">
        <div class="ui-dialog__header">
          <div>
            <DialogTitle class="ui-dialog__title">{{ title }}</DialogTitle>
            <DialogDescription v-if="description" class="ui-dialog__description">
              {{ description }}
            </DialogDescription>
          </div>
          <DialogClose class="ui-dialog__close" aria-label="ダイアログを閉じる" title="閉じる">
            <X :size="16" class="ui-icon" aria-hidden="true" />
          </DialogClose>
        </div>

        <div class="ui-dialog__body">
          <slot />
        </div>

        <div v-if="$slots.footer" class="ui-dialog__footer">
          <slot name="footer" />
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style>
.ui-dialog__overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-dialog-overlay);
  background-color: var(--color-overlay);
}

.ui-dialog__content {
  position: fixed;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  z-index: var(--z-dialog);
  width: min(36rem, calc(100vw - 1.5rem));
  max-height: calc(100dvh - 2rem);
  overflow-y: auto;
  padding: var(--space-xl);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-lg);
  background-color: var(--color-surface);
  color: var(--color-text);
  box-shadow: var(--shadow-lg);
}

.ui-dialog__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-md);
  margin-bottom: var(--space-lg);
}

.ui-dialog__title {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 600;
}

.ui-dialog__description {
  margin: var(--space-2xs) 0 0;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

.ui-dialog__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  min-width: var(--size-touch-target);
  min-height: var(--size-touch-target);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-elevated);
  color: var(--color-text-muted);
  cursor: pointer;
}

.ui-dialog__close:hover {
  background-color: var(--color-surface-hover);
  color: var(--color-text);
}

.ui-dialog__body {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.ui-dialog__footer {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-sm);
  margin-top: var(--space-lg);
}
</style>
