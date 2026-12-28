<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger,
} from 'reka-ui';

interface UiDropdownMenuProps {
  open?: boolean;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  collisionPadding?: number;
  contentLabel?: string;
  contentTestId?: string;
}

withDefaults(defineProps<UiDropdownMenuProps>(), {
  open: undefined,
  side: 'bottom',
  align: 'end',
  sideOffset: 8,
  collisionPadding: 12,
  contentLabel: undefined,
  contentTestId: undefined,
});

const emit = defineEmits<{
  'update:open': [open: boolean];
}>();
</script>

<template>
  <DropdownMenuRoot :open="open" @update:open="emit('update:open', $event)">
    <DropdownMenuTrigger as-child>
      <slot name="trigger" />
    </DropdownMenuTrigger>

    <DropdownMenuPortal>
      <DropdownMenuContent
        class="ui-dropdown__content"
        :side="side"
        :align="align"
        :side-offset="sideOffset"
        :collision-padding="collisionPadding"
        :aria-label="contentLabel"
        :data-testid="contentTestId"
      >
        <slot />
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>

<style>
.ui-dropdown__content {
  z-index: var(--z-popover);
  min-width: 15rem;
  max-width: min(
    20rem,
    calc(100vw - 1.5rem),
    var(--reka-dropdown-menu-content-available-width, calc(100vw - 1.5rem))
  );
  max-height: min(
    30rem,
    calc(100dvh - 1.5rem),
    var(--reka-dropdown-menu-content-available-height, calc(100dvh - 1.5rem))
  );
  overflow-y: auto;
  padding: var(--space-xs);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-elevated);
  color: var(--color-text);
  box-shadow: var(--shadow-lg);
}

.ui-dropdown__content:focus {
  outline: none;
}

.ui-dropdown__label {
  padding: var(--space-xs) var(--space-sm);
  font-size: var(--text-xs);
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.ui-dropdown__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  min-height: var(--size-control-sm);
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  color: var(--color-text);
  font-size: var(--text-sm);
  font-weight: 500;
  text-decoration: none;
  cursor: pointer;
  outline: none;
  user-select: none;
  transition:
    background-color var(--duration-fast) var(--easing-standard),
    color var(--duration-fast) var(--easing-standard);
}

.ui-dropdown__item[data-highlighted],
.ui-dropdown__item:hover,
.ui-dropdown__item:focus-visible {
  background-color: var(--color-control);
  color: var(--color-text);
}

.ui-dropdown__item:focus-visible {
  outline: var(--focus-ring-width) solid var(--focus-ring-color);
  outline-offset: -2px;
}

.ui-dropdown__item-main {
  display: inline-flex;
  align-items: center;
  gap: var(--space-sm);
  min-width: 0;
}

.ui-dropdown__item-external {
  color: var(--color-text-muted);
  flex-shrink: 0;
}

.ui-dropdown__separator {
  height: 1px;
  margin: var(--space-xs) 0;
  background-color: var(--color-border);
}

@media (pointer: coarse) {
  .ui-dropdown__item {
    min-height: var(--size-touch-target);
  }
}
</style>
