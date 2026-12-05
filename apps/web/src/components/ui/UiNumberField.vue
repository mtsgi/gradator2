<script setup lang="ts">
import { Minus, Plus } from '@lucide/vue';
import {
  NumberFieldDecrement,
  NumberFieldIncrement,
  NumberFieldInput,
  NumberFieldRoot,
} from 'reka-ui';
import { computed, watch } from 'vue';
import {
  formatNumberFieldDisplay,
  isDistinctNumericDraftInput,
  shouldCommitNumberFieldValue,
} from './number-field-precision.ts';

interface UiNumberFieldProps {
  modelValue: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  id?: string;
  ariaLabel: string;
  suffix?: string;
  formatOptions?: Intl.NumberFormatOptions;
  compact?: boolean;
}

const props = withDefaults(defineProps<UiNumberFieldProps>(), {
  min: undefined,
  max: undefined,
  step: 1,
  disabled: false,
  id: undefined,
  suffix: undefined,
  formatOptions: undefined,
  compact: false,
});

const emit = defineEmits<{
  'update:modelValue': [value: number];
  commit: [value: number];
}>();

const resolvedFormatOptions = computed<Intl.NumberFormatOptions>(() => ({
  useGrouping: false,
  maximumFractionDigits: 2,
  ...props.formatOptions,
}));

const formattedDisplayText = computed(() =>
  formatNumberFieldDisplay(props.modelValue, resolvedFormatOptions.value, 'en-US'),
);

let hasUserInteraction = false;

watch(
  () => props.modelValue,
  () => {
    hasUserInteraction = false;
  },
);

function markInteracted(): void {
  hasUserInteraction = true;
}

function handleRawInput(event: Event): void {
  const inputEl = event.target as HTMLInputElement | null;
  if (!inputEl) {
    return;
  }
  hasUserInteraction = isDistinctNumericDraftInput(inputEl.value, formattedDisplayText.value);
}

function handleInputKeyDown(event: KeyboardEvent): void {
  if (
    event.key === 'ArrowUp' ||
    event.key === 'ArrowDown' ||
    event.key === 'PageUp' ||
    event.key === 'PageDown' ||
    event.key === 'Home' ||
    event.key === 'End'
  ) {
    hasUserInteraction = true;
  }
}

function handleUpdate(value: number | undefined): void {
  const interacted = hasUserInteraction;
  hasUserInteraction = false;

  if (
    !shouldCommitNumberFieldValue({
      nextValue: value,
      currentModelValue: props.modelValue,
      formattedDisplayText: formattedDisplayText.value,
      hasUserInteraction: interacted,
    }) ||
    value === undefined
  ) {
    return;
  }
  emit('update:modelValue', value);
  emit('commit', value);
}
</script>

<template>
  <NumberFieldRoot
    :id="id"
    :model-value="modelValue"
    :min="min"
    :max="max"
    :step="step"
    :step-snapping="false"
    :disabled="disabled"
    :format-options="resolvedFormatOptions"
    locale="en-US"
    keep-value-on-unparsable-input
    class="ui-number-field"
    :class="{ 'ui-number-field--compact': compact }"
    @update:model-value="handleUpdate"
  >
    <NumberFieldDecrement
      class="ui-number-field__step"
      :aria-label="`${ariaLabel} を減らす`"
      @pointerdown="markInteracted"
      @click="markInteracted"
    >
      <Minus :size="compact ? 14 : 16" class="ui-icon" aria-hidden="true" />
    </NumberFieldDecrement>
    <div class="ui-number-field__input-wrap">
      <NumberFieldInput
        class="ui-number-field__input"
        :aria-label="ariaLabel"
        @input="handleRawInput"
        @wheel="markInteracted"
        @keydown="handleInputKeyDown"
      />
      <span v-if="suffix" class="ui-number-field__suffix" aria-hidden="true">
        {{ suffix }}
      </span>
    </div>
    <NumberFieldIncrement
      class="ui-number-field__step"
      :aria-label="`${ariaLabel} を増やす`"
      @pointerdown="markInteracted"
      @click="markInteracted"
    >
      <Plus :size="compact ? 14 : 16" class="ui-icon" aria-hidden="true" />
    </NumberFieldIncrement>
  </NumberFieldRoot>
</template>

<style scoped>
.ui-number-field {
  display: inline-flex;
  align-items: stretch;
  min-height: var(--size-control-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-subtle);
  overflow: hidden;
  transition: border-color var(--duration-fast) var(--easing-standard);
}

.ui-number-field:focus-within {
  border-color: var(--color-border-focus);
}

.ui-number-field[data-disabled] {
  opacity: 0.45;
  cursor: not-allowed;
}

.ui-number-field__step {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  min-width: 2rem;
  min-height: var(--size-control-sm);
  padding: 0 var(--space-xs);
  border: 0;
  background-color: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
  user-select: none;
  transition:
    background-color var(--duration-fast) var(--easing-standard),
    color var(--duration-fast) var(--easing-standard);
}

.ui-number-field__step:hover:not(:disabled) {
  background-color: var(--color-surface-hover);
  color: var(--color-text);
}

.ui-number-field__step:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.ui-number-field__input-wrap {
  display: inline-flex;
  align-items: center;
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  border-inline: 1px solid var(--color-border);
  padding-inline: var(--space-xs);
}

.ui-number-field__input {
  width: 100%;
  flex: 1 1 auto;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--color-text);
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.ui-number-field__input:focus {
  outline: none;
}

.ui-number-field__suffix {
  flex-shrink: 0;
  margin-left: var(--space-2xs);
  font-size: var(--text-xs);
  color: var(--color-text-muted);
  user-select: none;
}

.ui-number-field--compact .ui-number-field__step {
  min-width: 1.5rem;
  padding: 0 2px;
}

.ui-number-field--compact .ui-number-field__input {
  font-size: var(--text-xs);
}

@media (pointer: coarse) {
  .ui-number-field,
  .ui-number-field__step {
    min-height: var(--size-touch-target);
  }

  .ui-number-field__step {
    min-width: var(--size-touch-target);
  }

  .ui-number-field--compact .ui-number-field__step {
    min-width: 2rem;
  }
}
</style>
