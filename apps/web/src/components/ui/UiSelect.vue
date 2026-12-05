<script setup lang="ts">
import { Check, ChevronDown } from '@lucide/vue';
import {
  SelectContent,
  SelectIcon,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from 'reka-ui';

export interface UiSelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

interface UiSelectProps {
  modelValue: string;
  options: readonly UiSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
  compact?: boolean;
  triggerTestId?: string;
}

withDefaults(defineProps<UiSelectProps>(), {
  placeholder: '選択してください',
  disabled: false,
  id: undefined,
  ariaLabel: undefined,
  compact: false,
  triggerTestId: undefined,
});

const emit = defineEmits<{
  'update:modelValue': [value: string];
}>();

function handleUpdate(value: unknown): void {
  if (typeof value === 'string') {
    emit('update:modelValue', value);
  }
}
</script>

<template>
  <SelectRoot :model-value="modelValue" :disabled="disabled" @update:model-value="handleUpdate">
    <SelectTrigger
      :id="id"
      class="ui-select__trigger"
      :class="{ 'ui-select__trigger--compact': compact }"
      :aria-label="ariaLabel"
      :data-testid="triggerTestId"
    >
      <SelectValue :placeholder="placeholder" />
      <SelectIcon class="ui-select__icon" aria-hidden="true">
        <ChevronDown :size="compact ? 14 : 16" class="ui-icon" aria-hidden="true" />
      </SelectIcon>
    </SelectTrigger>

    <SelectPortal>
      <SelectContent
        class="ui-select__content"
        position="popper"
        :side-offset="6"
        :collision-padding="12"
      >
        <SelectViewport class="ui-select__viewport">
          <SelectItem
            v-for="option in options"
            :key="option.value"
            :value="option.value"
            :disabled="option.disabled"
            class="ui-select__item"
          >
            <SelectItemText>{{ option.label }}</SelectItemText>
            <SelectItemIndicator class="ui-select__indicator" aria-hidden="true">
              <Check :size="16" class="ui-icon" aria-hidden="true" />
            </SelectItemIndicator>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>

<style scoped>
.ui-select__trigger {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  width: 100%;
  min-height: var(--size-touch-target);
  padding: var(--space-xs) var(--space-md);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-subtle);
  color: var(--color-text);
  font-size: var(--text-sm);
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--easing-standard),
    border-color var(--duration-fast) var(--easing-standard);
}

.ui-select__trigger--compact {
  min-height: var(--size-control-sm);
  gap: var(--space-2xs);
  padding: var(--space-2xs) var(--space-xs);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
}

.ui-select__trigger:hover:not([data-disabled]) {
  background-color: var(--color-surface-elevated);
  border-color: var(--color-border-strong);
}

.ui-select__trigger[data-disabled] {
  opacity: 0.45;
  cursor: not-allowed;
}

.ui-select__icon {
  display: inline-flex;
  align-items: center;
  color: var(--color-text-muted);
}

@media (pointer: coarse) {
  .ui-select__trigger--compact {
    min-height: var(--size-touch-target);
  }
}
</style>

<style>
.ui-select__content {
  z-index: var(--z-popover);
  min-width: var(--reka-select-trigger-width);
  max-width: calc(100vw - 1.5rem);
  max-height: min(18rem, var(--reka-select-content-available-height, 18rem));
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-elevated);
  color: var(--color-text);
  box-shadow: var(--shadow-md);
  overflow: hidden;
}

.ui-select__viewport {
  padding: var(--space-2xs);
}

.ui-select__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  min-height: var(--size-touch-target);
  padding: var(--space-xs) var(--space-md);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  cursor: pointer;
  outline: none;
  user-select: none;
}

.ui-select__item[data-highlighted] {
  background-color: var(--color-accent-subtle);
  color: var(--color-accent);
}

.ui-select__item[data-disabled] {
  opacity: 0.45;
  cursor: not-allowed;
}

.ui-select__indicator {
  display: inline-flex;
  align-items: center;
  color: var(--color-accent);
}
</style>
