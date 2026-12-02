<script setup lang="ts">
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from 'reka-ui';
import { computed, onBeforeUnmount, watch, type CSSProperties } from 'vue';
import { createGestureId } from './gesture-id.ts';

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
  'update:modelValue': [value: number, gestureId: number];
  commit: [value: number, gestureId: number];
  cancel: [gestureId: number];
}>();

const SLIDER_NAV_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
]);

const sliderValues = computed(() => [props.modelValue]);

let lastEmittedValue = props.modelValue;
let activePointerId: number | null = null;
let activeGestureId: number | null = null;
let didEmitLiveUpdate = false;
let canceledPointerId: number | null = null;
let suppressCancelCommit = false;

watch(
  () => props.modelValue,
  (nextValue) => {
    lastEmittedValue = nextValue;
  },
  { flush: 'sync' },
);

watch(
  () => props.disabled,
  (isDisabled) => {
    if (isDisabled && activePointerId !== null) {
      const gestureId = activeGestureId;
      canceledPointerId = activePointerId;
      activePointerId = null;
      activeGestureId = null;
      didEmitLiveUpdate = false;
      lastEmittedValue = props.modelValue;
      suppressCancelCommit = true;
      if (gestureId !== null) {
        emit('cancel', gestureId);
      }
      queueMicrotask(() => {
        suppressCancelCommit = false;
      });
    }
  },
);

function handleUpdate(values: number[] | undefined): void {
  const next = values?.[0];
  if (next === undefined || !Number.isFinite(next) || suppressCancelCommit) {
    return;
  }
  if (Object.is(next, lastEmittedValue)) {
    return;
  }
  const gestureId = activeGestureId ?? (activeGestureId = createGestureId());
  lastEmittedValue = next;
  didEmitLiveUpdate = true;
  emit('update:modelValue', next, gestureId);
}

function handleValueCommit(values: number[]): void {
  if (suppressCancelCommit) {
    suppressCancelCommit = false;
    return;
  }
  const next = values[0];
  if (next === undefined || !Number.isFinite(next)) {
    return;
  }
  const gestureId = activeGestureId ?? createGestureId();
  activeGestureId = null;
  didEmitLiveUpdate = false;
  // Reka UI Slider emits `valueCommit` before `update:modelValue` on keyboard
  // interactions; ensure the parent receives the value update prior to commit.
  if (!Object.is(next, lastEmittedValue)) {
    lastEmittedValue = next;
    emit('update:modelValue', next, gestureId);
  }
  emit('commit', next, gestureId);
}

function settleEndedPointerGesture(): void {
  if (activePointerId !== null || activeGestureId === null) {
    return;
  }
  const gestureId = activeGestureId;
  const hadLiveUpdate = didEmitLiveUpdate;
  activeGestureId = null;
  didEmitLiveUpdate = false;
  // Reka UI Slider skips `valueCommit` if a pointer drag returns to its starting
  // value; still emit `commit` so the parent closes the pending no-op transaction.
  if (hadLiveUpdate && !suppressCancelCommit) {
    emit('commit', props.modelValue, gestureId);
  }
}

function handlePointerDownCapture(event: PointerEvent): void {
  if (props.disabled) {
    return;
  }
  if (activePointerId !== null && event.pointerId !== activePointerId) {
    // Ignore secondary pointers while a drag is already active (multi-touch)
    event.stopPropagation();
    return;
  }
  suppressCancelCommit = false;
  if (canceledPointerId === event.pointerId) {
    canceledPointerId = null;
  }
  activePointerId = event.pointerId;
  activeGestureId = createGestureId();
  didEmitLiveUpdate = false;
  lastEmittedValue = props.modelValue;
}

function handlePointerMoveCapture(event: PointerEvent): void {
  if (
    (activePointerId !== null && event.pointerId !== activePointerId) ||
    (canceledPointerId !== null && event.pointerId === canceledPointerId)
  ) {
    event.stopPropagation();
  }
}

function handlePointerUpCapture(event: PointerEvent): void {
  if (canceledPointerId !== null && event.pointerId === canceledPointerId) {
    canceledPointerId = null;
    event.stopPropagation();
    return;
  }
  if (activePointerId !== null && event.pointerId !== activePointerId) {
    event.stopPropagation();
    return;
  }
  if (event.pointerId === activePointerId) {
    activePointerId = null;
  }
}

function handlePointerCancelCapture(event: PointerEvent): void {
  if (props.disabled) {
    return;
  }
  if (activePointerId !== null && event.pointerId !== activePointerId) {
    event.stopPropagation();
    return;
  }
  if (activePointerId === null) {
    return;
  }

  const pointerId = activePointerId;
  const gestureId = activeGestureId;
  activePointerId = null;
  activeGestureId = null;
  didEmitLiveUpdate = false;
  lastEmittedValue = props.modelValue;
  canceledPointerId = pointerId;
  suppressCancelCommit = true;

  const target = event.target;
  if (target instanceof HTMLElement) {
    try {
      if (target.hasPointerCapture(pointerId)) {
        target.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore when capture is not held (e.g. synthetic events)
    }
  }

  if (gestureId !== null) {
    emit('cancel', gestureId);
  }

  // Reka UI Slider only emits `valueCommit` on `lostpointercapture` when the
  // current value still differs from the value at `pointerdown`. Because parent
  // cancel reverts `modelValue`, `valueCommit` often never fires; reset the
  // suppression flag on the next microtask so subsequent keyboard/pointer input
  // is never swallowed.
  queueMicrotask(() => {
    suppressCancelCommit = false;
  });
}

function handleLostPointerCaptureCapture(event: PointerEvent): void {
  if (event.pointerId === canceledPointerId) {
    canceledPointerId = null;
    // Allow Reka SliderImpl's `onLostpointercapture` to run so it cleans up its
    // internal `slidingPointerIds`, while suppressing any synchronous `valueCommit`.
    suppressCancelCommit = true;
    queueMicrotask(() => {
      suppressCancelCommit = false;
    });
    return;
  }
  if (activePointerId !== null && event.pointerId !== activePointerId) {
    event.stopPropagation();
    return;
  }
  if (event.pointerId === activePointerId) {
    activePointerId = null;
  }
}

function handleKeyDownCapture(event: KeyboardEvent): void {
  // Never carry over pointercancel suppression into keyboard interactions.
  suppressCancelCommit = false;
  if (activePointerId === null && SLIDER_NAV_KEYS.has(event.key)) {
    activeGestureId = createGestureId();
    didEmitLiveUpdate = false;
    lastEmittedValue = props.modelValue;
  }
}

function handleFocusOut(): void {
  suppressCancelCommit = false;
}

onBeforeUnmount(() => {
  if (activePointerId !== null) {
    const gestureId = activeGestureId ?? createGestureId();
    activePointerId = null;
    activeGestureId = null;
    didEmitLiveUpdate = false;
    emit('commit', props.modelValue, gestureId);
  }
});
</script>

<template>
  <div
    class="ui-slider-host"
    @pointerdown.capture="handlePointerDownCapture"
    @pointermove.capture="handlePointerMoveCapture"
    @pointerup.capture="handlePointerUpCapture"
    @pointerup="settleEndedPointerGesture"
    @pointercancel.capture="handlePointerCancelCapture"
    @lostpointercapture.capture="handleLostPointerCaptureCapture"
    @lostpointercapture="settleEndedPointerGesture"
    @keydown.capture="handleKeyDownCapture"
    @focusout="handleFocusOut"
  >
    <SliderRoot
      :model-value="sliderValues"
      :min="min"
      :max="max"
      :step="step"
      :disabled="disabled"
      class="ui-slider"
      @update:model-value="handleUpdate"
      @value-commit="handleValueCommit"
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
      <SliderThumb
        class="ui-slider__thumb"
        :aria-label="ariaLabel"
        :aria-valuetext="ariaValuetext"
      />
    </SliderRoot>
  </div>
</template>

<style scoped>
.ui-slider-host {
  display: block;
  width: 100%;
}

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
