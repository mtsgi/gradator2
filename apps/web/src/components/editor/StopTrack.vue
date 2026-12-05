<script setup lang="ts">
import type { ColorStop } from '@gradator/core';
import { Plus } from '@lucide/vue';
import { computed, onBeforeUnmount, ref } from 'vue';
import { clampChannel, formatColorCss } from '../../lib/color-adapter.ts';
import { snapPercent } from '../../lib/linear-geometry.ts';
import { getStopPercent, type RepeatingPeriodInfo } from '../../lib/stop-helpers.ts';
import { createGestureId } from '../ui/gesture-id.ts';

interface StopTrackProps {
  colorStops: readonly ColorStop[];
  selectedStopId: string | null;
  horizontalTrackCss: string | null;
  repeating: boolean;
  repeatingPeriod: RepeatingPeriodInfo | null;
  canRemoveStop: boolean;
  hasNonPercentStop?: boolean;
}

const props = withDefaults(defineProps<StopTrackProps>(), {
  hasNonPercentStop: false,
});

const emit = defineEmits<{
  'select:stop': [stopId: string];
  'update:stopPosition': [stopId: string, percent: number, gestureId: number];
  'commit:stopPosition': [stopId: string, percent: number, gestureId: number];
  'cancel:stopPosition': [stopId: string, gestureId: number];
  'add:stopAt': [percent: number];
  'add:stopNearSelected': [];
  'remove:stop': [stopId: string];
}>();

interface ActiveTrackDrag {
  readonly stopId: string;
  readonly pointerId: number;
  readonly gestureId: number;
  readonly captureEl: HTMLElement;
  lastValue: number;
  hasLiveUpdate: boolean;
}

interface ActiveBarTap {
  readonly pointerId: number;
  readonly captureEl: HTMLElement;
  readonly startX: number;
  readonly startY: number;
  moved: boolean;
}

const TAP_THRESHOLD_PX = 4;

const barRef = ref<HTMLElement | null>(null);
let activeDrag: ActiveTrackDrag | null = null;
let activeBarTap: ActiveBarTap | null = null;
let removePointerFallbackListeners: (() => void) | null = null;
let lastHandledPointerEvent: PointerEvent | null = null;

interface TrackStopHandle {
  readonly id: string;
  readonly index: number;
  readonly percent: number;
  readonly clampedLeft: number;
  readonly cssColor: string;
  readonly isSelected: boolean;
}

const stopHandles = computed<readonly TrackStopHandle[]>(() => {
  const handles: TrackStopHandle[] = [];
  for (let i = 0; i < props.colorStops.length; i += 1) {
    const stop = props.colorStops[i];
    const percent = getStopPercent(stop);
    if (percent === null) {
      continue;
    }
    handles.push({
      id: stop.id,
      index: i,
      percent,
      clampedLeft: clampChannel(percent, 0, 100),
      cssColor: formatColorCss(stop.color),
      isSelected: stop.id === props.selectedStopId,
    });
  }
  return handles;
});

const trackFillStyle = computed(() => ({
  backgroundImage: props.horizontalTrackCss ?? 'none',
}));

const repeatingBracketStyle = computed(() => {
  if (!props.repeating || !props.repeatingPeriod) {
    return null;
  }
  const start = clampChannel(props.repeatingPeriod.startPercent, 0, 100);
  const end = clampChannel(props.repeatingPeriod.endPercent, 0, 100);
  return {
    left: `${start}%`,
    width: `${Math.max(0, end - start)}%`,
  };
});

const repeatingSpanLabel = computed(() => {
  if (!props.repeating || !props.repeatingPeriod) {
    return null;
  }
  const formatted = Number(props.repeatingPeriod.spanPercent.toFixed(2));
  if (props.repeatingPeriod.isDegenerate) {
    return '周期: 0%（縮退）';
  }
  if (formatted >= 100) {
    return `周期: ${formatted}%（Stop 範囲を狭めると繰り返されます）`;
  }
  return `基準周期: ${formatted}%`;
});

function getPercentFromClientX(clientX: number, shiftKey: boolean): number {
  const bar = barRef.value;
  if (!bar) {
    return 0;
  }
  const rect = bar.getBoundingClientRect();
  if (rect.width <= 0) {
    return 0;
  }
  const rawPercent = ((clientX - rect.left) / rect.width) * 100;
  return snapPercent(rawPercent, shiftKey ? 5 : 1);
}

function focusWithoutScroll(el: HTMLElement): void {
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
}

function setCaptureSafely(el: HTMLElement, pointerId: number): boolean {
  try {
    el.setPointerCapture(pointerId);
    return el.hasPointerCapture(pointerId);
  } catch {
    return false;
  }
}

function releaseCaptureSafely(el: HTMLElement, pointerId: number): void {
  try {
    if (el.hasPointerCapture(pointerId)) {
      el.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore when capture is not held
  }
}

function clearPointerFallbackListeners(): void {
  if (removePointerFallbackListeners !== null) {
    removePointerFallbackListeners();
    removePointerFallbackListeners = null;
  }
}

function attachPointerFallbackListeners(pointerId: number): void {
  clearPointerFallbackListeners();
  if (typeof window === 'undefined') {
    return;
  }
  const onWindowMove = (event: PointerEvent): void => {
    if (event === lastHandledPointerEvent || event.pointerId !== pointerId) {
      return;
    }
    processPointerMove(event);
  };
  const onWindowUp = (event: PointerEvent): void => {
    if (event === lastHandledPointerEvent || event.pointerId !== pointerId) {
      return;
    }
    processPointerUp(event);
  };
  const onWindowCancel = (event: PointerEvent): void => {
    if (event === lastHandledPointerEvent || event.pointerId !== pointerId) {
      return;
    }
    processPointerCancel(event);
  };
  window.addEventListener('pointermove', onWindowMove, false);
  window.addEventListener('pointerup', onWindowUp, false);
  window.addEventListener('pointercancel', onWindowCancel, false);
  removePointerFallbackListeners = () => {
    window.removeEventListener('pointermove', onWindowMove, false);
    window.removeEventListener('pointerup', onWindowUp, false);
    window.removeEventListener('pointercancel', onWindowCancel, false);
  };
}

function handleBarPointerDown(event: PointerEvent): void {
  if (event.button !== 0 && event.pointerType === 'mouse') {
    return;
  }
  if (activeDrag !== null || activeBarTap !== null) {
    return;
  }
  const bar = barRef.value;
  if (!bar) {
    return;
  }

  const captured = setCaptureSafely(bar, event.pointerId);

  activeBarTap = {
    pointerId: event.pointerId,
    captureEl: bar,
    startX: event.clientX,
    startY: event.clientY,
    moved: false,
  };

  if (!captured) {
    attachPointerFallbackListeners(event.pointerId);
  }
}

function handleBarTapPointerMove(event: PointerEvent): void {
  if (activeBarTap === null || activeBarTap.pointerId !== event.pointerId) {
    return;
  }
  if (
    Math.hypot(event.clientX - activeBarTap.startX, event.clientY - activeBarTap.startY) >
    TAP_THRESHOLD_PX
  ) {
    activeBarTap.moved = true;
  }
}

function handleBarTapPointerUp(event: PointerEvent): void {
  if (activeBarTap === null || activeBarTap.pointerId !== event.pointerId) {
    return;
  }
  const tap = activeBarTap;
  activeBarTap = null;
  clearPointerFallbackListeners();
  releaseCaptureSafely(tap.captureEl, tap.pointerId);

  const releaseDist = Math.hypot(event.clientX - tap.startX, event.clientY - tap.startY);
  if (tap.moved || releaseDist > TAP_THRESHOLD_PX) {
    return;
  }
  const bar = barRef.value;
  if (!bar) {
    return;
  }
  const rect = bar.getBoundingClientRect();
  if (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  ) {
    return;
  }
  const percent = getPercentFromClientX(event.clientX, event.shiftKey);
  emit('add:stopAt', percent);
}

function handleBarTapPointerCancel(event: PointerEvent): void {
  if (activeBarTap !== null && activeBarTap.pointerId === event.pointerId) {
    const tap = activeBarTap;
    activeBarTap = null;
    clearPointerFallbackListeners();
    releaseCaptureSafely(tap.captureEl, tap.pointerId);
  }
}

function handleBarTapLostPointerCapture(event: PointerEvent): void {
  if (activeBarTap !== null && activeBarTap.pointerId === event.pointerId) {
    activeBarTap = null;
    clearPointerFallbackListeners();
  }
}

function handleStopPointerDown(stop: TrackStopHandle, event: PointerEvent): void {
  if (event.button !== 0 && event.pointerType === 'mouse') {
    return;
  }
  event.stopPropagation();
  if (activeDrag !== null) {
    return;
  }
  event.preventDefault();
  if (activeBarTap !== null) {
    const tap = activeBarTap;
    activeBarTap = null;
    clearPointerFallbackListeners();
    releaseCaptureSafely(tap.captureEl, tap.pointerId);
  }

  emit('select:stop', stop.id);

  const target = event.currentTarget as HTMLElement;
  // Capture on the static bar container rather than the <button> handle because
  // crossing another stop reorders <button> siblings via insertBefore, which
  // would otherwise fire lostpointercapture and abort the drag mid-gesture.
  const captureEl = barRef.value ?? target;
  const captured = setCaptureSafely(captureEl, event.pointerId);
  focusWithoutScroll(target);

  activeDrag = {
    stopId: stop.id,
    pointerId: event.pointerId,
    gestureId: createGestureId(),
    captureEl,
    lastValue: stop.percent,
    hasLiveUpdate: false,
  };

  if (!captured) {
    attachPointerFallbackListeners(event.pointerId);
  }
}

function handleStopPointerMove(event: PointerEvent): void {
  if (activeDrag === null || activeDrag.pointerId !== event.pointerId) {
    return;
  }
  const nextPercent = getPercentFromClientX(event.clientX, event.shiftKey);
  activeDrag.lastValue = nextPercent;
  activeDrag.hasLiveUpdate = true;
  emit('update:stopPosition', activeDrag.stopId, nextPercent, activeDrag.gestureId);
}

function handleStopPointerUp(event: PointerEvent): void {
  if (activeDrag === null || activeDrag.pointerId !== event.pointerId) {
    return;
  }
  const finished = activeDrag;
  activeDrag = null;
  clearPointerFallbackListeners();
  releaseCaptureSafely(finished.captureEl, finished.pointerId);
  if (finished.hasLiveUpdate) {
    emit('commit:stopPosition', finished.stopId, finished.lastValue, finished.gestureId);
  }
}

function handleStopPointerCancel(event: PointerEvent): void {
  if (activeDrag === null || activeDrag.pointerId !== event.pointerId) {
    return;
  }
  const canceled = activeDrag;
  activeDrag = null;
  clearPointerFallbackListeners();
  releaseCaptureSafely(canceled.captureEl, canceled.pointerId);
  if (canceled.hasLiveUpdate) {
    emit('cancel:stopPosition', canceled.stopId, canceled.gestureId);
  }
}

function handleStopLostPointerCapture(event: PointerEvent): void {
  if (activeDrag === null || activeDrag.pointerId !== event.pointerId) {
    return;
  }
  const finished = activeDrag;
  activeDrag = null;
  clearPointerFallbackListeners();
  if (finished.hasLiveUpdate) {
    emit('commit:stopPosition', finished.stopId, finished.lastValue, finished.gestureId);
  }
}

function processPointerMove(event: PointerEvent): void {
  if (activeDrag !== null) {
    handleStopPointerMove(event);
  } else if (activeBarTap !== null) {
    handleBarTapPointerMove(event);
  }
}

function processPointerUp(event: PointerEvent): void {
  if (activeDrag !== null) {
    handleStopPointerUp(event);
  } else if (activeBarTap !== null) {
    handleBarTapPointerUp(event);
  }
}

function processPointerCancel(event: PointerEvent): void {
  if (activeDrag !== null) {
    handleStopPointerCancel(event);
  } else if (activeBarTap !== null) {
    handleBarTapPointerCancel(event);
  }
}

function handleBarPointerMove(event: PointerEvent): void {
  lastHandledPointerEvent = event;
  processPointerMove(event);
}

function handleBarPointerUp(event: PointerEvent): void {
  lastHandledPointerEvent = event;
  processPointerUp(event);
}

function handleBarPointerCancel(event: PointerEvent): void {
  lastHandledPointerEvent = event;
  processPointerCancel(event);
}

function handleBarLostPointerCapture(event: PointerEvent): void {
  if (activeDrag !== null) {
    handleStopLostPointerCapture(event);
  } else if (activeBarTap !== null) {
    handleBarTapLostPointerCapture(event);
  }
}

function handleStopKeyDown(stop: TrackStopHandle, event: KeyboardEvent): void {
  const step = event.shiftKey ? 5 : 1;

  if (event.key === 'Delete' || event.key === 'Backspace') {
    if (props.canRemoveStop) {
      event.preventDefault();
      emit('remove:stop', stop.id);
    }
    return;
  }

  let nextPercent: number | null = null;
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowUp':
      nextPercent = snapPercent(stop.percent + step, 1);
      break;
    case 'ArrowLeft':
    case 'ArrowDown':
      nextPercent = snapPercent(stop.percent - step, 1);
      break;
    case 'Home':
      nextPercent = 0;
      break;
    case 'End':
      nextPercent = 100;
      break;
    default:
      return;
  }

  event.preventDefault();
  if (Object.is(nextPercent, stop.percent)) {
    return;
  }
  emit('select:stop', stop.id);
  const gestureId = createGestureId();
  emit('update:stopPosition', stop.id, nextPercent, gestureId);
  emit('commit:stopPosition', stop.id, nextPercent, gestureId);
}

onBeforeUnmount(() => {
  clearPointerFallbackListeners();
  activeBarTap = null;
  if (activeDrag !== null) {
    const finished = activeDrag;
    activeDrag = null;
    if (finished.hasLiveUpdate) {
      emit('commit:stopPosition', finished.stopId, finished.lastValue, finished.gestureId);
    }
  }
});
</script>

<template>
  <section class="stop-track" aria-label="Stop 編集トラック">
    <div class="stop-track__header">
      <div class="stop-track__title-group">
        <span class="stop-track__title">Stop トラック</span>
        <span
          v-if="repeatingSpanLabel"
          class="stop-track__period-badge"
          :class="{ 'stop-track__period-badge--warn': repeatingPeriod?.isDegenerate }"
          data-testid="track-repeating-period-label"
        >
          {{ repeatingSpanLabel }}
        </span>
      </div>

      <button
        type="button"
        class="ui-button ui-button--compact"
        data-testid="track-add-stop"
        @click="emit('add:stopNearSelected')"
      >
        <Plus :size="16" class="ui-icon" aria-hidden="true" />
        <span>追加</span>
      </button>
    </div>

    <div class="stop-track__rail-wrap">
      <div
        ref="barRef"
        class="stop-track__bar checkerboard-bg"
        data-testid="stop-track-bar"
        @pointerdown="handleBarPointerDown"
        @pointermove="handleBarPointerMove"
        @pointerup="handleBarPointerUp"
        @pointercancel="handleBarPointerCancel"
        @lostpointercapture="handleBarLostPointerCapture"
        @contextmenu.prevent
      >
        <div
          class="stop-track__fill"
          :class="{
            'stop-track__fill--fallback': horizontalTrackCss === null && hasNonPercentStop,
          }"
          :style="trackFillStyle"
          data-testid="stop-track-fill"
        />

        <div
          v-if="repeatingBracketStyle && !repeatingPeriod?.isDegenerate"
          class="stop-track__repeating-bracket"
          :style="repeatingBracketStyle"
          data-testid="track-repeating-bracket"
          aria-hidden="true"
        />

        <button
          v-for="handle in stopHandles"
          :key="handle.id"
          type="button"
          class="stop-track__handle"
          :class="{ 'stop-track__handle--selected': handle.isSelected }"
          :style="{ left: `${handle.clampedLeft}%` }"
          role="slider"
          :aria-label="`トラック ストップ ${handle.index + 1} の位置`"
          :aria-valuemin="0"
          :aria-valuemax="100"
          :aria-valuenow="Math.round(handle.percent)"
          :aria-valuetext="`${Math.round(handle.percent)}%`"
          :data-selected="handle.isSelected ? 'true' : 'false'"
          :data-testid="`track-stop-handle-${handle.id}`"
          @pointerdown="handleStopPointerDown(handle, $event)"
          @touchstart.prevent
          @contextmenu.prevent
          @keydown="handleStopKeyDown(handle, $event)"
        >
          <span class="stop-track__handle-box checkerboard-bg">
            <span class="stop-track__handle-swatch" :style="{ backgroundColor: handle.cssColor }" />
          </span>
        </button>
      </div>

      <div class="stop-track__scale" aria-hidden="true">
        <span>0%</span>
        <span>50%</span>
        <span>100%</span>
      </div>

      <p
        v-if="horizontalTrackCss === null && hasNonPercentStop"
        class="stop-track__fallback-note"
        data-testid="stop-track-fallback-note"
      >
        % 以外の単位を含む Stop
        があるため、トラック背景の描画を省略しています（プレビュー・一覧・CSS
        出力では元の単位を保持します）。
      </p>
    </div>
  </section>
</template>

<style scoped>
.stop-track {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  padding: var(--space-md);
  background-color: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  min-width: 0;
}

.stop-track__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
}

.stop-track__title-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-sm);
  min-width: 0;
}

.stop-track__title {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text-subtle);
}

.stop-track__period-badge {
  padding: 2px var(--space-xs);
  border-radius: var(--radius-xs);
  background-color: var(--color-accent-subtle);
  color: var(--color-accent-hover);
  font-family: var(--font-mono);
  font-size: 0.7rem;
}

.stop-track__period-badge--warn {
  background-color: var(--color-warning-subtle);
  color: var(--color-warning);
}

.stop-track__rail-wrap {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-xs) var(--space-sm) 0;
}

.stop-track__bar {
  position: relative;
  width: 100%;
  height: 1.75rem;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  cursor: copy;
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.stop-track__fill {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
}

.stop-track__repeating-bracket {
  position: absolute;
  top: -3px;
  bottom: -3px;
  border: 2px solid var(--color-accent);
  border-radius: var(--radius-sm);
  pointer-events: none;
}

.stop-track__handle {
  position: absolute;
  top: 50%;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2.5rem;
  padding: 0;
  border: 0;
  background: transparent;
  transform: translate(-50%, -50%);
  cursor: grab;
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.stop-track__handle:active {
  cursor: grabbing;
}

.stop-track__handle--selected {
  z-index: 4;
}

.stop-track__handle-box {
  position: relative;
  display: block;
  width: 1.125rem;
  height: 1.625rem;
  border: 2px solid var(--color-text);
  border-radius: var(--radius-xs);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
  pointer-events: none;
  transition:
    transform var(--duration-fast) var(--easing-standard),
    border-color var(--duration-fast) var(--easing-standard);
}

.stop-track__handle--selected .stop-track__handle-box {
  border-color: var(--color-accent);
  transform: scale(1.12);
}

.stop-track__handle-swatch {
  position: absolute;
  inset: 0;
}

.stop-track__scale {
  display: flex;
  justify-content: space-between;
  font-family: var(--font-mono);
  font-size: 0.7rem;
  color: var(--color-text-muted);
}

.stop-track__fill--fallback {
  background-color: var(--color-surface-subtle);
  background-image: repeating-linear-gradient(
    -45deg,
    rgb(150 155 168 / 0.14) 0 6px,
    transparent 6px 12px
  );
}

.stop-track__fallback-note {
  margin: 0;
  font-size: 0.7rem;
  line-height: 1.4;
  color: var(--color-text-muted);
}

@media (pointer: coarse) {
  .stop-track__rail-wrap {
    padding: var(--space-sm) var(--space-md) 0;
  }

  .stop-track__handle {
    width: var(--size-touch-target);
    height: var(--size-touch-target);
  }
}
</style>
