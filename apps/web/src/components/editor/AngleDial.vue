<script setup lang="ts">
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
} from '@lucide/vue';
import { computed, onBeforeUnmount, ref } from 'vue';
import { normalizeHue } from '../../lib/color-adapter.ts';
import { computeAngleFromCenter, snapAngleDegrees } from '../../lib/linear-geometry.ts';
import { createGestureId } from '../ui/gesture-id.ts';

interface AngleDialProps {
  modelValue: number;
  disabled?: boolean;
}

const props = withDefaults(defineProps<AngleDialProps>(), {
  disabled: false,
});

const emit = defineEmits<{
  'update:modelValue': [degrees: number, gestureId: number];
  commit: [degrees: number, gestureId: number];
  cancel: [gestureId: number];
}>();

const ANGLE_PRESETS = [
  { degrees: 0, icon: ArrowUp, label: '0度（上）' },
  { degrees: 45, icon: ArrowUpRight, label: '45度（右上）' },
  { degrees: 90, icon: ArrowRight, label: '90度（右）' },
  { degrees: 135, icon: ArrowDownRight, label: '135度（右下）' },
  { degrees: 180, icon: ArrowDown, label: '180度（下）' },
  { degrees: 225, icon: ArrowDownLeft, label: '225度（左下）' },
  { degrees: 270, icon: ArrowLeft, label: '270度（左）' },
  { degrees: 315, icon: ArrowUpLeft, label: '315度（左上）' },
] as const;

const DIAL_CENTER = 36;
const DIAL_RADIUS = 24;

const dialRef = ref<SVGSVGElement | null>(null);

interface ActiveDialDrag {
  readonly pointerId: number;
  readonly gestureId: number;
  readonly captureEl: Element;
  lastValue: number;
  hasLiveUpdate: boolean;
}

let activeDrag: ActiveDialDrag | null = null;

const normalizedAngle = computed(() => normalizeHue(props.modelValue));

const knobPoint = computed(() => {
  const rad = (normalizedAngle.value * Math.PI) / 180;
  return {
    x: DIAL_CENTER + Math.sin(rad) * DIAL_RADIUS,
    y: DIAL_CENTER - Math.cos(rad) * DIAL_RADIUS,
  };
});

function computePointerAngle(event: PointerEvent): number | null {
  const dial = dialRef.value;
  if (!dial) {
    return null;
  }
  const rect = dial.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return null;
  }
  const center = {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  };
  const raw = computeAngleFromCenter(
    center,
    { x: event.clientX, y: event.clientY },
    normalizedAngle.value,
  );
  return snapAngleDegrees(raw, event.shiftKey ? 15 : 1);
}

function focusWithoutScroll(el: Element): void {
  if (el instanceof SVGElement || el instanceof HTMLElement) {
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
  }
}

function setCaptureSafely(el: Element, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // Ignore when synthetic events do not support pointer capture
  }
}

function releaseCaptureSafely(el: Element, pointerId: number): void {
  try {
    if (el.hasPointerCapture(pointerId)) {
      el.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore when capture is not held
  }
}

function handlePointerDown(event: PointerEvent): void {
  if (props.disabled) {
    return;
  }
  if (event.button !== 0 && event.pointerType === 'mouse') {
    return;
  }
  if (activeDrag !== null) {
    return;
  }
  event.preventDefault();

  const target = event.currentTarget as Element;
  setCaptureSafely(target, event.pointerId);
  focusWithoutScroll(target);

  const gestureId = createGestureId();
  const nextDegrees = computePointerAngle(event) ?? normalizedAngle.value;
  activeDrag = {
    pointerId: event.pointerId,
    gestureId,
    captureEl: target,
    lastValue: nextDegrees,
    hasLiveUpdate: true,
  };
  emit('update:modelValue', nextDegrees, gestureId);
}

function handlePointerMove(event: PointerEvent): void {
  if (activeDrag === null || activeDrag.pointerId !== event.pointerId || props.disabled) {
    return;
  }
  const nextDegrees = computePointerAngle(event);
  if (nextDegrees === null) {
    return;
  }
  activeDrag.lastValue = nextDegrees;
  activeDrag.hasLiveUpdate = true;
  emit('update:modelValue', nextDegrees, activeDrag.gestureId);
}

function handlePointerUp(event: PointerEvent): void {
  if (activeDrag === null || activeDrag.pointerId !== event.pointerId) {
    return;
  }
  const finished = activeDrag;
  activeDrag = null;
  releaseCaptureSafely(finished.captureEl, finished.pointerId);
  if (finished.hasLiveUpdate) {
    emit('commit', finished.lastValue, finished.gestureId);
  }
}

function handlePointerCancel(event: PointerEvent): void {
  if (activeDrag === null || activeDrag.pointerId !== event.pointerId) {
    return;
  }
  const canceled = activeDrag;
  activeDrag = null;
  releaseCaptureSafely(canceled.captureEl, canceled.pointerId);
  if (canceled.hasLiveUpdate) {
    emit('cancel', canceled.gestureId);
  }
}

function handleLostPointerCapture(event: PointerEvent): void {
  if (activeDrag === null || activeDrag.pointerId !== event.pointerId) {
    return;
  }
  const finished = activeDrag;
  activeDrag = null;
  if (finished.hasLiveUpdate) {
    emit('commit', finished.lastValue, finished.gestureId);
  }
}

function handleKeyDown(event: KeyboardEvent): void {
  if (props.disabled) {
    return;
  }
  const step = event.shiftKey ? 15 : 1;
  let nextDegrees: number | null = null;

  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowUp':
      nextDegrees = normalizeHue(normalizedAngle.value + step);
      break;
    case 'ArrowLeft':
    case 'ArrowDown':
      nextDegrees = normalizeHue(normalizedAngle.value - step);
      break;
    case 'Home':
      nextDegrees = 0;
      break;
    default:
      return;
  }

  event.preventDefault();
  if (Object.is(nextDegrees, normalizedAngle.value)) {
    return;
  }
  const gestureId = createGestureId();
  emit('update:modelValue', nextDegrees, gestureId);
  emit('commit', nextDegrees, gestureId);
}

function selectPreset(degrees: number): void {
  if (props.disabled || Object.is(degrees, normalizedAngle.value)) {
    return;
  }
  const gestureId = createGestureId();
  emit('update:modelValue', degrees, gestureId);
  emit('commit', degrees, gestureId);
}

onBeforeUnmount(() => {
  if (activeDrag !== null) {
    const finished = activeDrag;
    activeDrag = null;
    if (finished.hasLiveUpdate) {
      emit('commit', finished.lastValue, finished.gestureId);
    }
  }
});
</script>

<template>
  <div class="angle-dial-wrap">
    <svg
      ref="dialRef"
      class="angle-dial"
      viewBox="0 0 72 72"
      width="72"
      height="72"
      role="slider"
      :tabindex="disabled ? -1 : 0"
      aria-label="グラデーション角度ダイヤル"
      :aria-valuemin="0"
      :aria-valuemax="359"
      :aria-valuenow="Math.round(normalizedAngle)"
      :aria-valuetext="`${Math.round(normalizedAngle)}度`"
      :aria-disabled="disabled ? 'true' : undefined"
      data-testid="angle-dial"
      @pointerdown="handlePointerDown"
      @pointermove="handlePointerMove"
      @pointerup="handlePointerUp"
      @pointercancel="handlePointerCancel"
      @lostpointercapture="handleLostPointerCapture"
      @contextmenu.prevent
      @keydown="handleKeyDown"
    >
      <circle :cx="DIAL_CENTER" :cy="DIAL_CENTER" :r="DIAL_RADIUS + 6" class="angle-dial__ring" />
      <line :x1="DIAL_CENTER" :y1="8" :x2="DIAL_CENTER" :y2="13" class="angle-dial__tick" />
      <line :x1="64" :y1="DIAL_CENTER" :x2="59" :y2="DIAL_CENTER" class="angle-dial__tick" />
      <line :x1="DIAL_CENTER" :y1="64" :x2="DIAL_CENTER" :y2="59" class="angle-dial__tick" />
      <line :x1="8" :y1="DIAL_CENTER" :x2="13" :y2="DIAL_CENTER" class="angle-dial__tick" />

      <line
        :x1="DIAL_CENTER"
        :y1="DIAL_CENTER"
        :x2="knobPoint.x"
        :y2="knobPoint.y"
        class="angle-dial__needle"
      />
      <circle :cx="DIAL_CENTER" :cy="DIAL_CENTER" r="2.5" class="angle-dial__pivot" />
      <circle :cx="knobPoint.x" :cy="knobPoint.y" r="5" class="angle-dial__knob" />
    </svg>

    <div class="angle-presets" role="group" aria-label="45度刻み角度ショートカット">
      <button
        v-for="preset in ANGLE_PRESETS"
        :key="preset.degrees"
        type="button"
        class="angle-presets__btn"
        :aria-pressed="Math.abs(normalizedAngle - preset.degrees) < 0.001"
        :aria-label="preset.label"
        :title="preset.label"
        :disabled="disabled"
        :data-testid="`angle-preset-${preset.degrees}`"
        @click="selectPreset(preset.degrees)"
      >
        <component :is="preset.icon" :size="16" class="ui-icon" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.angle-dial-wrap {
  display: flex;
  align-items: center;
  gap: var(--space-md);
}

.angle-dial {
  flex-shrink: 0;
  cursor: grab;
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
  border-radius: var(--radius-full);
}

.angle-dial:active {
  cursor: grabbing;
}

.angle-dial[aria-disabled='true'] {
  opacity: 0.45;
  cursor: not-allowed;
}

.angle-dial__ring {
  fill: var(--color-surface-subtle);
  stroke: var(--color-border-strong);
  stroke-width: 1.5;
}

.angle-dial:hover:not([aria-disabled='true']) .angle-dial__ring {
  border-color: var(--color-accent);
  stroke: var(--color-accent);
}

.angle-dial__tick {
  stroke: var(--color-border-strong);
  stroke-width: 1.5;
  stroke-linecap: round;
}

.angle-dial__needle {
  stroke: var(--color-accent);
  stroke-width: 2;
  stroke-linecap: round;
}

.angle-dial__pivot {
  fill: var(--color-text-muted);
}

.angle-dial__knob {
  fill: var(--color-text);
  stroke: var(--color-accent);
  stroke-width: 2;
}

.angle-presets {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-2xs);
  flex: 1 1 auto;
  min-width: 0;
}

.angle-presets__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 2rem;
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-surface-subtle);
  color: var(--color-text-muted);
  font-size: var(--text-sm);
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--easing-standard),
    border-color var(--duration-fast) var(--easing-standard),
    color var(--duration-fast) var(--easing-standard);
}

.angle-presets__btn:hover:not(:disabled) {
  background-color: var(--color-control);
  color: var(--color-text);
}

.angle-presets__btn[aria-pressed='true'] {
  background-color: var(--color-accent-subtle);
  border-color: var(--color-accent);
  color: var(--color-accent-hover);
}

.angle-presets__btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

@media (pointer: coarse) {
  .angle-presets__btn {
    min-height: var(--size-touch-target);
  }
}
</style>
