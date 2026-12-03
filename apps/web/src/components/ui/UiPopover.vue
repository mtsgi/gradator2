<script setup lang="ts">
import { X } from '@lucide/vue';
import { PopoverClose, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui';

interface UiPopoverProps {
  open?: boolean;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  collisionPadding?: number;
  contentLabel?: string;
  showClose?: boolean;
}

withDefaults(defineProps<UiPopoverProps>(), {
  open: undefined,
  side: 'bottom',
  align: 'start',
  sideOffset: 8,
  collisionPadding: 12,
  contentLabel: undefined,
  showClose: true,
});

const emit = defineEmits<{
  'update:open': [open: boolean];
}>();
</script>

<template>
  <PopoverRoot :open="open" @update:open="emit('update:open', $event)">
    <PopoverTrigger as-child>
      <slot name="trigger" />
    </PopoverTrigger>

    <PopoverPortal>
      <PopoverContent
        class="ui-popover__content"
        :side="side"
        :align="align"
        :side-offset="sideOffset"
        :collision-padding="collisionPadding"
        avoid-collisions
        sticky="partial"
        :aria-label="contentLabel"
      >
        <div v-if="showClose" class="ui-popover__header">
          <span v-if="contentLabel" class="ui-popover__title">{{ contentLabel }}</span>
          <PopoverClose class="ui-popover__close" aria-label="閉じる" title="閉じる">
            <X :size="16" class="ui-icon" aria-hidden="true" />
          </PopoverClose>
        </div>
        <slot />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style>
.ui-popover__content {
  z-index: var(--z-popover);
  width: min(21rem, calc(100vw - 1.5rem));
  max-width: min(
    calc(100vw - 1.5rem),
    var(--reka-popover-content-available-width, calc(100vw - 1.5rem))
  );
  max-height: min(
    38rem,
    calc(100dvh - 1.5rem),
    var(--reka-popover-content-available-height, calc(100dvh - 1.5rem))
  );
  overflow-y: auto;
  padding: var(--space-md);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-lg);
  background-color: var(--color-surface-elevated);
  color: var(--color-text);
  box-shadow: var(--shadow-lg);
}

.ui-popover__content:focus {
  outline: none;
}

.ui-popover__header {
  position: sticky;
  top: calc(var(--space-md) * -1);
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  margin: calc(var(--space-md) * -1) calc(var(--space-md) * -1) var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  background-color: var(--color-surface-elevated);
  border-bottom: 1px solid var(--color-border);
}

.ui-popover__title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text);
}

.ui-popover__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 2.25rem;
  min-height: 2.25rem;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background-color: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
}

.ui-popover__close:hover {
  background-color: var(--color-surface-hover);
  color: var(--color-text);
}

@media (pointer: coarse) {
  .ui-popover__close {
    min-width: var(--size-touch-target);
    min-height: var(--size-touch-target);
  }
}
</style>
