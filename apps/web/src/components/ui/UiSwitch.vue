<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui';

interface UiSwitchProps {
  modelValue: boolean;
  id?: string;
  label?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

withDefaults(defineProps<UiSwitchProps>(), {
  id: undefined,
  label: undefined,
  ariaLabel: undefined,
  disabled: false,
});

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
}>();

function handleUpdate(value: boolean): void {
  emit('update:modelValue', value);
}
</script>

<template>
  <div class="ui-switch-field">
    <SwitchRoot
      :id="id"
      :model-value="modelValue"
      :disabled="disabled"
      :aria-label="label ? undefined : ariaLabel"
      class="ui-switch"
      @update:model-value="handleUpdate"
    >
      <SwitchThumb class="ui-switch__thumb" />
    </SwitchRoot>
    <label v-if="label" :for="id" class="ui-switch__label">
      {{ label }}
    </label>
  </div>
</template>

<style scoped>
.ui-switch-field {
  display: inline-flex;
  align-items: center;
  gap: var(--space-sm);
  min-height: var(--size-touch-target);
}

.ui-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 2.75rem;
  height: 1.625rem;
  padding: 2px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-full);
  background-color: var(--color-surface-subtle);
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--easing-standard),
    border-color var(--duration-fast) var(--easing-standard);
}

.ui-switch[data-state='checked'] {
  background-color: var(--color-accent);
  border-color: var(--color-accent);
}

.ui-switch[data-disabled] {
  opacity: 0.45;
  cursor: not-allowed;
}

.ui-switch__thumb {
  display: block;
  width: 1.25rem;
  height: 1.25rem;
  border-radius: var(--radius-full);
  background-color: var(--color-text);
  box-shadow: var(--shadow-sm);
  transform: translateX(0);
  transition: transform var(--duration-fast) var(--easing-standard);
}

.ui-switch[data-state='checked'] .ui-switch__thumb {
  transform: translateX(1.125rem);
  background-color: var(--color-text-on-accent);
}

.ui-switch__label {
  font-size: var(--text-sm);
  color: var(--color-text);
  cursor: pointer;
  user-select: none;
}
</style>
