<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { clampChannel, normalizeHue } from '../../lib/color-adapter.ts';
import { createGestureId } from './gesture-id.ts';

export interface SaturationValuePayload {
  readonly saturation: number;
  readonly value: number;
}

interface UiColorArea2dProps {
  hue: number;
  saturation: number;
  value: number;
  disabled?: boolean;
  ariaLabel?: string;
}

const props = withDefaults(defineProps<UiColorArea2dProps>(), {
  disabled: false,
  ariaLabel: '色の彩度と明度',
});

const emit = defineEmits<{
  'update:sv': [payload: SaturationValuePayload, gestureId: number];
  commit: [payload: SaturationValuePayload, gestureId: number];
  cancel: [gestureId: number];
}>();

const padRef = ref<HTMLElement | null>(null);
const thumbRef = ref<HTMLElement | null>(null);

const safeHue = computed(() => normalizeHue(props.hue));
const safeSaturation = computed(() => clampChannel(props.saturation, 0, 100));
const safeValue = computed(() => clampChannel(props.value, 0, 100));

const roundedSaturation = computed(() => Math.round(safeSaturation.value));
const roundedValue = computed(() => Math.round(safeValue.value));

const padBackgroundStyle = computed(() => ({
  backgroundImage: `linear-gradient(to top, #000000, transparent), linear-gradient(to right, #ffffff, hsl(${safeHue.value} 100% 50%))`,
}));

const thumbStyle = computed(() => ({
  left: `${safeSaturation.value}%`,
  top: `${100 - safeValue.value}%`,
}));

let isDragging = false;
let activePointerId: number | null = null;
let activeDragGestureId: number | null = null;
let activeSaturationGestureId: number | null = null;
let activeValueGestureId: number | null = null;
let lastSv: SaturationValuePayload = {
  saturation: props.saturation,
  value: props.value,
};

watch(
  () => [props.saturation, props.value] as const,
  ([s, v]) => {
    lastSv = {
      saturation: clampChannel(s, 0, 100),
      value: clampChannel(v, 0, 100),
    };
  },
);

watch(
  () => props.disabled,
  (isDisabled) => {
    if (isDisabled && isDragging) {
      const gestureId = activeDragGestureId;
      isDragging = false;
      activePointerId = null;
      activeDragGestureId = null;
      if (gestureId !== null) {
        emit('cancel', gestureId);
      }
    }
  },
);

function releaseCaptureSafely(element: HTMLElement | null, pointerId: number): void {
  if (!element) {
    return;
  }
  try {
    if (element.hasPointerCapture(pointerId)) {
      element.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore when pointer capture was not active (e.g. synthetic test events)
  }
}

function getSvFromPointer(event: PointerEvent): SaturationValuePayload {
  const pad = padRef.value;
  if (!pad) {
    return lastSv;
  }
  const rect = pad.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return lastSv;
  }
  const xRatio = clampChannel((event.clientX - rect.left) / rect.width, 0, 1);
  const yRatio = clampChannel((event.clientY - rect.top) / rect.height, 0, 1);
  return {
    saturation: xRatio * 100,
    value: (1 - yRatio) * 100,
  };
}

function handlePointerDown(event: PointerEvent): void {
  if (props.disabled) {
    return;
  }
  if (event.button !== 0 && event.pointerType === 'mouse') {
    return;
  }
  // Ignore secondary pointers while a drag is already active (multi-touch)
  if (isDragging) {
    return;
  }
  const pad = padRef.value;
  if (!pad) {
    return;
  }

  event.preventDefault();
  isDragging = true;
  activePointerId = event.pointerId;
  const gestureId = createGestureId();
  activeDragGestureId = gestureId;

  try {
    pad.setPointerCapture(event.pointerId);
  } catch {
    // Synthetic pointer events in tests may not support setPointerCapture
  }

  const next = getSvFromPointer(event);
  lastSv = next;
  emit('update:sv', next, gestureId);
  thumbRef.value?.focus({ preventScroll: true });
}

function handlePointerMove(event: PointerEvent): void {
  if (
    !isDragging ||
    props.disabled ||
    event.pointerId !== activePointerId ||
    activeDragGestureId === null
  ) {
    return;
  }
  const next = getSvFromPointer(event);
  lastSv = next;
  emit('update:sv', next, activeDragGestureId);
}

function handlePointerUp(event: PointerEvent): void {
  if (!isDragging || event.pointerId !== activePointerId) {
    return;
  }
  const pointerId = activePointerId;
  const gestureId = activeDragGestureId ?? createGestureId();
  // Clear dragging state BEFORE releasing capture so lostpointercapture never double-commits
  isDragging = false;
  activePointerId = null;
  activeDragGestureId = null;
  releaseCaptureSafely(padRef.value, pointerId);
  emit('commit', lastSv, gestureId);
}

function handlePointerCancel(event: PointerEvent): void {
  if (!isDragging || event.pointerId !== activePointerId) {
    return;
  }
  const pointerId = activePointerId;
  const gestureId = activeDragGestureId;
  // Clear dragging state BEFORE releasing capture so lostpointercapture never commits after cancel
  isDragging = false;
  activePointerId = null;
  activeDragGestureId = null;
  releaseCaptureSafely(padRef.value, pointerId);
  if (gestureId !== null) {
    emit('cancel', gestureId);
  }
}

function handleLostPointerCapture(event: PointerEvent): void {
  if (!isDragging || event.pointerId !== activePointerId) {
    return;
  }
  const gestureId = activeDragGestureId ?? createGestureId();
  isDragging = false;
  activePointerId = null;
  activeDragGestureId = null;
  emit('commit', lastSv, gestureId);
}

function handleThumbKeyDown(event: KeyboardEvent): void {
  if (props.disabled) {
    return;
  }

  const step = event.shiftKey ? 10 : 1;
  let nextS = safeSaturation.value;
  let nextV = safeValue.value;

  switch (event.key) {
    case 'ArrowLeft':
      nextS = clampChannel(nextS - step, 0, 100);
      break;
    case 'ArrowRight':
      nextS = clampChannel(nextS + step, 0, 100);
      break;
    case 'ArrowUp':
      nextV = clampChannel(nextV + step, 0, 100);
      break;
    case 'ArrowDown':
      nextV = clampChannel(nextV - step, 0, 100);
      break;
    case 'PageUp':
      nextV = clampChannel(nextV + 10, 0, 100);
      break;
    case 'PageDown':
      nextV = clampChannel(nextV - 10, 0, 100);
      break;
    case 'Home':
      nextS = 0;
      break;
    case 'End':
      nextS = 100;
      break;
    default:
      return;
  }

  event.preventDefault();
  if (Object.is(nextS, safeSaturation.value) && Object.is(nextV, safeValue.value)) {
    return;
  }
  const next: SaturationValuePayload = { saturation: nextS, value: nextV };
  const gestureId = createGestureId();
  lastSv = next;
  emit('update:sv', next, gestureId);
  emit('commit', next, gestureId);
}

function handleSaturationRangeInput(event: Event): void {
  if (props.disabled) {
    return;
  }
  const target = event.target as HTMLInputElement;
  const parsed = Number(target.value);
  if (!Number.isFinite(parsed)) {
    return;
  }
  const gestureId = activeSaturationGestureId ?? (activeSaturationGestureId = createGestureId());
  const next: SaturationValuePayload = {
    saturation: clampChannel(parsed, 0, 100),
    value: safeValue.value,
  };
  lastSv = next;
  emit('update:sv', next, gestureId);
}

function handleSaturationRangeChange(event: Event): void {
  if (props.disabled) {
    return;
  }
  const target = event.target as HTMLInputElement;
  const parsed = Number(target.value);
  if (!Number.isFinite(parsed)) {
    return;
  }
  const gestureId = activeSaturationGestureId ?? createGestureId();
  activeSaturationGestureId = null;
  const next: SaturationValuePayload = {
    saturation: clampChannel(parsed, 0, 100),
    value: safeValue.value,
  };
  lastSv = next;
  emit('commit', next, gestureId);
}

function handleValueRangeInput(event: Event): void {
  if (props.disabled) {
    return;
  }
  const target = event.target as HTMLInputElement;
  const parsed = Number(target.value);
  if (!Number.isFinite(parsed)) {
    return;
  }
  const gestureId = activeValueGestureId ?? (activeValueGestureId = createGestureId());
  const next: SaturationValuePayload = {
    saturation: safeSaturation.value,
    value: clampChannel(parsed, 0, 100),
  };
  lastSv = next;
  emit('update:sv', next, gestureId);
}

function handleValueRangeChange(event: Event): void {
  if (props.disabled) {
    return;
  }
  const target = event.target as HTMLInputElement;
  const parsed = Number(target.value);
  if (!Number.isFinite(parsed)) {
    return;
  }
  const gestureId = activeValueGestureId ?? createGestureId();
  activeValueGestureId = null;
  const next: SaturationValuePayload = {
    saturation: safeSaturation.value,
    value: clampChannel(parsed, 0, 100),
  };
  lastSv = next;
  emit('commit', next, gestureId);
}

onBeforeUnmount(() => {
  if (isDragging) {
    const gestureId = activeDragGestureId ?? createGestureId();
    isDragging = false;
    activePointerId = null;
    activeDragGestureId = null;
    emit('commit', lastSv, gestureId);
  }
  if (activeSaturationGestureId !== null) {
    const gestureId = activeSaturationGestureId;
    activeSaturationGestureId = null;
    emit('commit', lastSv, gestureId);
  }
  if (activeValueGestureId !== null) {
    const gestureId = activeValueGestureId;
    activeValueGestureId = null;
    emit('commit', lastSv, gestureId);
  }
});
</script>

<template>
  <div
    class="ui-color-area"
    role="group"
    :aria-label="ariaLabel"
    :aria-disabled="disabled ? 'true' : undefined"
    :data-disabled="disabled ? '' : undefined"
  >
    <div
      ref="padRef"
      class="ui-color-area__pad"
      :style="padBackgroundStyle"
      data-testid="color-area-pad"
      @pointerdown="handlePointerDown"
      @pointermove="handlePointerMove"
      @pointerup="handlePointerUp"
      @pointercancel="handlePointerCancel"
      @lostpointercapture="handleLostPointerCapture"
      @contextmenu.prevent
    >
      <div
        ref="thumbRef"
        class="ui-color-area__thumb"
        :style="thumbStyle"
        role="application"
        aria-roledescription="2D color pad"
        :aria-label="`${ariaLabel} 2D操作（彩度 ${roundedSaturation}%、明度 ${roundedValue}%）`"
        :aria-disabled="disabled ? 'true' : undefined"
        :tabindex="disabled ? -1 : 0"
        data-testid="color-area-thumb"
        @keydown="handleThumbKeyDown"
      />
    </div>

    <div class="ui-color-area__axes">
      <label class="ui-color-area__axis">
        <span class="ui-color-area__axis-label">
          <span>彩度 (S)</span>
          <span class="ui-color-area__axis-value">{{ roundedSaturation }}%</span>
        </span>
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          :value="roundedSaturation"
          :disabled="disabled"
          :aria-label="`${ariaLabel} 彩度`"
          :aria-valuetext="`${roundedSaturation}%`"
          class="ui-color-area__axis-range"
          @input="handleSaturationRangeInput"
          @change="handleSaturationRangeChange"
        />
      </label>

      <label class="ui-color-area__axis">
        <span class="ui-color-area__axis-label">
          <span>明度 (V)</span>
          <span class="ui-color-area__axis-value">{{ roundedValue }}%</span>
        </span>
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          :value="roundedValue"
          :disabled="disabled"
          :aria-label="`${ariaLabel} 明度`"
          :aria-valuetext="`${roundedValue}%`"
          class="ui-color-area__axis-range"
          @input="handleValueRangeInput"
          @change="handleValueRangeChange"
        />
      </label>
    </div>
  </div>
</template>

<style scoped>
.ui-color-area {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.ui-color-area[data-disabled] {
  opacity: 0.45;
}

.ui-color-area__pad {
  position: relative;
  width: 100%;
  height: 9rem;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border-strong);
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
  cursor: crosshair;
}

.ui-color-area[data-disabled] .ui-color-area__pad {
  cursor: not-allowed;
}

.ui-color-area__thumb {
  position: absolute;
  width: var(--size-slider-thumb);
  height: var(--size-slider-thumb);
  transform: translate(-50%, -50%);
  border-radius: var(--radius-full);
  border: 2px solid #ffffff;
  box-shadow:
    0 0 0 1px rgb(2 6 23 / 0.75),
    var(--shadow-sm);
  background-color: transparent;
  pointer-events: none;
}

.ui-color-area__thumb:focus-visible {
  outline: var(--focus-ring-width) solid var(--focus-ring-color);
  outline-offset: var(--focus-ring-offset);
}

.ui-color-area__axes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-sm);
}

.ui-color-area__axis {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
}

.ui-color-area__axis-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.ui-color-area__axis-value {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  color: var(--color-text-subtle);
}

.ui-color-area__axis-range {
  width: 100%;
  min-height: 1.75rem;
  margin: 0;
  accent-color: var(--color-accent);
  touch-action: none;
  cursor: pointer;
}

.ui-color-area__axis-range:disabled {
  cursor: not-allowed;
}

@media (pointer: coarse) {
  .ui-color-area__axis-range {
    min-height: var(--size-touch-target);
  }
}
</style>
