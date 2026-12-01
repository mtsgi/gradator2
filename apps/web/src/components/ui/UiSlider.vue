<script setup lang="ts">
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from 'reka-ui';
import { computed, watch, type CSSProperties } from 'vue';

interface UiSliderProps {
  modelValue: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  ariaLabel: string;
  ariaValuetext?: string;
  trackStyle?: CSSProperties;
  checkerboard?: boolean;
  hideRange?: boolean;
}

const props = withDefaults(defineProps<UiSliderProps>(), {
  min: 0,
  max: 100,
  step: 1,
  disabled: false,
  ariaValuetext: undefined,
  trackStyle: undefined,
  checkerboard: false,
  hideRange: false,
});

const emit = defineEmits<{
  'update:modelValue': [value: number];
  commit: [value: number];
  cancel: [];
}>();

const sliderValues = computed(() => [props.modelValue]);

let lastEmittedValue = props.modelValue;
let pointerCanceled = false;

watch(
  () => props.modelValue,
  (nextValue) => {
    lastEmittedValue = nextValue;
  },
);

function handleUpdate(values: number[] | undefined): void {
  const next = values?.[0];
  if (next === undefined || !Number.isFinite(next) || pointerCanceled) {
    return;
  }
  if (Object.is(next, lastEmittedValue)) {
    return;
  }
  lastEmittedValue = next;
  emit('update:modelValue', next);
}

function handleValueCommit(values: number[]): void {
  if (pointerCanceled) {
    pointerCanceled = false;
    return;
  }
  const next = values[0];
  if (next === undefined || !Number.isFinite(next)) {
    return;
  }
  // Reka UI Slider emits `valueCommit` before `update:modelValue` on keyboard
  // interactions; ensure the parent receives the value update prior to commit.
  if (!Object.is(next, lastEmittedValue)) {
    lastEmittedValue = next;
    emit('update:modelValue', next);
  }
  emit('commit', next);
}

function handlePointerDown(): void {
  pointerCanceled = false;
}

function handlePointerCancel(): void {
  if (props.disabled) {
    return;
  }
  pointerCanceled = true;
  emit('cancel');
}
</script>

<template>
  <SliderRoot
    :model-value="sliderValues"
    :min="min"
    :max="max"
    :step="step"
    :disabled="disabled"
    class="ui-slider"
    @update:model-value="handleUpdate"
    @value-commit="handleValueCommit"
    @pointerdown="handlePointerDown"
    @pointercancel="handlePointerCancel"
  >
    <SliderTrack class="ui-slider__track" :class="{ 'checkerboard-bg': checkerboard }">
      <span
        v-if="trackStyle"
        class="ui-slider__track-overlay"
        :style="trackStyle"
        aria-hidden="true"
      />
      <SliderRange v-if="!hideRange" class="ui-slider__range" />
    </SliderTrack>
    <SliderThumb class="ui-slider__thumb" :aria-label="ariaLabel" :aria-valuetext="ariaValuetext" />
  </SliderRoot>
</template>

<style scoped>
.ui-slider {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  min-height: var(--size-touch-target);
  user-select: none;
  touch-action: none;
  cursor: pointer;
}

.ui-slider[data-disabled] {
  opacity: 0.45;
  cursor: not-allowed;
}

.ui-slider__track {
  position: relative;
  flex-grow: 1;
  height: var(--size-slider-track);
  border-radius: var(--radius-full);
  background-color: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  overflow: hidden;
}

.ui-slider__track-overlay {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
}

.ui-slider__range {
  position: absolute;
  top: 0;
  bottom: 0;
  background-color: var(--color-accent);
  border-radius: inherit;
}

.ui-slider__thumb {
  display: block;
  width: var(--size-slider-thumb);
  height: var(--size-slider-thumb);
  border-radius: var(--radius-full);
  background-color: var(--color-text);
  border: 2px solid var(--color-bg);
  box-shadow: var(--shadow-sm);
  transition: transform var(--duration-fast) var(--easing-standard);
}

.ui-slider:not([data-disabled]) .ui-slider__thumb:hover {
  transform: scale(1.08);
}

.ui-slider__thumb:focus-visible {
  outline: var(--focus-ring-width) solid var(--focus-ring-color);
  outline-offset: var(--focus-ring-offset);
}
</style>
