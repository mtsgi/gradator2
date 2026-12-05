<script setup lang="ts">
import {
  isAnglePercentage,
  type AnglePercentage,
  type ColorStop,
  type GradientKind,
} from '@gradator/core';
import { Plus } from '@lucide/vue';
import { computed, onBeforeUnmount, ref } from 'vue';
import { clampChannel, formatColorCss } from '../../lib/color-adapter.ts';
import {
  conicPositionToPercent,
  createConicPosition,
  formatConicNumber,
  formatStopPositionText,
  getConicDragStep,
  getConicUnitPeriod,
  isConicPositionInRange,
  percentToConicPosition,
  snapConicUnitValue,
  type ConicRepeatingPeriodInfo,
} from '../../lib/conic-geometry.ts';
import { snapPercent } from '../../lib/linear-geometry.ts';
import { getStopPercent, type RepeatingPeriodInfo } from '../../lib/stop-helpers.ts';
import { createGestureId } from '../ui/gesture-id.ts';

interface StopTrackProps {
  kind?: GradientKind;
  colorStops: readonly ColorStop[];
  selectedStopId: string | null;
  horizontalTrackCss: string | null;
  trackFallbackReason?: string | null;
  repeating: boolean;
  repeatingPeriod: RepeatingPeriodInfo | null;
  conicRepeatingPeriod?: ConicRepeatingPeriodInfo | null;
  canRemoveStop: boolean;
  hasNonPercentStop?: boolean;
  hasOmittedStopPosition?: boolean;
}

const props = withDefaults(defineProps<StopTrackProps>(), {
  kind: 'linear',
  trackFallbackReason: null,
  conicRepeatingPeriod: null,
  hasNonPercentStop: false,
  hasOmittedStopPosition: false,
});

const emit = defineEmits<{
  'select:stop': [stopId: string];
  'update:stopPosition': [stopId: string, percent: number, gestureId: number];
  'commit:stopPosition': [stopId: string, percent: number, gestureId: number];
  'cancel:stopPosition': [stopId: string, gestureId: number];
  'update:stopPositionValue': [stopId: string, position: AnglePercentage, gestureId: number];
  'commit:stopPositionValue': [stopId: string, position: AnglePercentage, gestureId: number];
  'cancel:stopPositionValue': [stopId: string, gestureId: number];
  'add:stopAt': [percent: number];
  'add:stopNearSelected': [];
  'remove:stop': [stopId: string];
}>();

interface ActiveTrackDrag {
  readonly stopId: string;
  readonly pointerId: number;
  readonly gestureId: number;
  readonly captureEl: HTMLElement;
  readonly conicUnit: AnglePercentage['unit'] | null;
  lastValue: number;
  lastConicPosition: AnglePercentage | null;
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
  readonly conicPosition: AnglePercentage | null;
  readonly valueText: string;
}

interface OutOfRangeTrackStop {
  readonly id: string;
  readonly index: number;
  readonly cssColor: string;
  readonly side: 'below' | 'above';
  readonly displayText: string;
  readonly isSelected: boolean;
}

const stopHandles = computed<readonly TrackStopHandle[]>(() => {
  const handles: TrackStopHandle[] = [];
  for (let i = 0; i < props.colorStops.length; i += 1) {
    const stop = props.colorStops[i];
    if (props.kind === 'conic') {
      if (stop.position === undefined || !isAnglePercentage(stop.position)) {
        continue;
      }
      if (!isConicPositionInRange(stop.position)) {
        continue;
      }
      const relPct = conicPositionToPercent(stop.position);
      if (relPct === null) {
        continue;
      }
      handles.push({
        id: stop.id,
        index: i,
        percent: relPct,
        clampedLeft: clampChannel(relPct, 0, 100),
        cssColor: formatColorCss(stop.color),
        isSelected: stop.id === props.selectedStopId,
        conicPosition: stop.position,
        valueText: formatStopPositionText(stop.position),
      });
      continue;
    }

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
      conicPosition: null,
      valueText: `${Math.round(percent)}%`,
    });
  }
  return handles;
});

const outOfRangeTrackStops = computed<readonly OutOfRangeTrackStop[]>(() => {
  if (props.kind !== 'conic') {
    return [];
  }
  const items: OutOfRangeTrackStop[] = [];
  for (let i = 0; i < props.colorStops.length; i += 1) {
    const stop = props.colorStops[i];
    if (stop.position === undefined || !isAnglePercentage(stop.position)) {
      continue;
    }
    if (isConicPositionInRange(stop.position)) {
      continue;
    }
    items.push({
      id: stop.id,
      index: i,
      cssColor: formatColorCss(stop.color),
      side: stop.position.value < 0 ? 'below' : 'above',
      displayText: formatStopPositionText(stop.position),
      isSelected: stop.id === props.selectedStopId,
    });
  }
  return items;
});

const trackFillStyle = computed(() => ({
  backgroundImage: props.horizontalTrackCss ?? 'none',
}));

const showFallbackFill = computed(
  () =>
    props.horizontalTrackCss === null &&
    (props.trackFallbackReason !== null || props.hasNonPercentStop),
);

const resolvedFallbackNote = computed<string | null>(() => {
  if (props.horizontalTrackCss !== null) {
    return null;
  }
  if (props.trackFallbackReason !== null) {
    return props.trackFallbackReason;
  }
  if (props.hasNonPercentStop) {
    return '% 以外の単位を含む Stop があるため、トラック背景の描画を省略しています（プレビュー・一覧・CSS 出力では元の単位を保持します）。';
  }
  return null;
});

const repeatingBracketStyle = computed(() => {
  if (!props.repeating || !props.repeatingPeriod) {
    return null;
  }
  if (props.kind === 'conic' && props.conicRepeatingPeriod?.isOutOfRange) {
    return null;
  }
  const start = clampChannel(props.repeatingPeriod.startPercent, 0, 100);
  const end = clampChannel(props.repeatingPeriod.endPercent, 0, 100);
  return {
    left: `${start}%`,
    width: `${Math.max(0, end - start)}%`,
  };
});

const isRepeatingBadgeWarn = computed(() => {
  if (props.repeatingPeriod?.isDegenerate) {
    return true;
  }
  if (props.kind === 'conic' && props.conicRepeatingPeriod !== null) {
    return (
      props.conicRepeatingPeriod.status === 'degenerate' ||
      props.conicRepeatingPeriod.status === 'out-of-range' ||
      props.conicRepeatingPeriod.status === 'uncalculable'
    );
  }
  return false;
});

const repeatingSpanLabel = computed(() => {
  if (!props.repeating) {
    return null;
  }
  if (props.kind === 'conic' && props.conicRepeatingPeriod !== null) {
    const info = props.conicRepeatingPeriod;
    if (info.status === 'uncalculable') {
      return '周期: 算出不可';
    }
    if (info.status === 'degenerate') {
      return '周期: 0%（縮退）';
    }
    if (info.status === 'out-of-range') {
      const startText =
        info.startPercent !== null ? `${formatConicNumber(info.startPercent, 2)}%` : '?';
      const endText = info.endPercent !== null ? `${formatConicNumber(info.endPercent, 2)}%` : '?';
      return `基準周期: 範囲外（${startText}〜${endText}）`;
    }
    if (info.status === 'full') {
      return '周期: 100%（Stop 範囲を狭めると繰り返されます）';
    }
    if (info.spanPercent !== null) {
      return `基準周期: ${formatConicNumber(info.spanPercent, 2)}%`;
    }
  }
  if (!props.repeatingPeriod) {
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

function getRawPercentFromClientX(clientX: number): number {
  const bar = barRef.value;
  if (!bar) {
    return 0;
  }
  const rect = bar.getBoundingClientRect();
  if (rect.width <= 0) {
    return 0;
  }
  return clampChannel(((clientX - rect.left) / rect.width) * 100, 0, 100);
}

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
    conicUnit: props.kind === 'conic' ? (stop.conicPosition?.unit ?? null) : null,
    lastValue: stop.percent,
    lastConicPosition: stop.conicPosition,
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
  if (activeDrag.conicUnit !== null) {
    const rawPercent = getRawPercentFromClientX(event.clientX);
    const nextPos = percentToConicPosition(rawPercent, activeDrag.conicUnit, {
      clamp: true,
      snap: true,
      shiftKey: event.shiftKey,
    });
    if (nextPos === null) {
      return;
    }
    activeDrag.lastConicPosition = nextPos;
    activeDrag.hasLiveUpdate = true;
    emit('update:stopPositionValue', activeDrag.stopId, nextPos, activeDrag.gestureId);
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
    if (finished.conicUnit !== null && finished.lastConicPosition !== null) {
      emit(
        'commit:stopPositionValue',
        finished.stopId,
        finished.lastConicPosition,
        finished.gestureId,
      );
    } else {
      emit('commit:stopPosition', finished.stopId, finished.lastValue, finished.gestureId);
    }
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
    if (canceled.conicUnit !== null) {
      emit('cancel:stopPositionValue', canceled.stopId, canceled.gestureId);
    } else {
      emit('cancel:stopPosition', canceled.stopId, canceled.gestureId);
    }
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
    if (finished.conicUnit !== null && finished.lastConicPosition !== null) {
      emit(
        'commit:stopPositionValue',
        finished.stopId,
        finished.lastConicPosition,
        finished.gestureId,
      );
    } else {
      emit('commit:stopPosition', finished.stopId, finished.lastValue, finished.gestureId);
    }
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
  if (event.key === 'Delete' || event.key === 'Backspace') {
    if (props.canRemoveStop) {
      event.preventDefault();
      emit('remove:stop', stop.id);
    }
    return;
  }

  if (props.kind === 'conic' && stop.conicPosition !== null) {
    const unit = stop.conicPosition.unit;
    const period = getConicUnitPeriod(unit);
    const conicStep = getConicDragStep(unit, event.shiftKey);
    let rawNext: number | null = null;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        rawNext = stop.conicPosition.value + conicStep;
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        rawNext = stop.conicPosition.value - conicStep;
        break;
      case 'Home':
        rawNext = 0;
        break;
      case 'End':
        rawNext = period;
        break;
      default:
        return;
    }

    event.preventDefault();
    const nextVal =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? period
          : snapConicUnitValue(rawNext, unit, { clamp: true, step: conicStep });
    if (Object.is(nextVal, stop.conicPosition.value)) {
      return;
    }
    const nextPos = createConicPosition(nextVal, unit);
    emit('select:stop', stop.id);
    const gestureId = createGestureId();
    emit('update:stopPositionValue', stop.id, nextPos, gestureId);
    emit('commit:stopPositionValue', stop.id, nextPos, gestureId);
    return;
  }

  const step = event.shiftKey ? 5 : 1;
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
      if (finished.conicUnit !== null && finished.lastConicPosition !== null) {
        emit(
          'commit:stopPositionValue',
          finished.stopId,
          finished.lastConicPosition,
          finished.gestureId,
        );
      } else {
        emit('commit:stopPosition', finished.stopId, finished.lastValue, finished.gestureId);
      }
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
          :class="{ 'stop-track__period-badge--warn': isRepeatingBadgeWarn }"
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
            'stop-track__fill--fallback': showFallbackFill,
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
          :aria-valuetext="handle.valueText"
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

      <div
        v-if="outOfRangeTrackStops.length > 0"
        class="stop-track__out-of-range"
        data-testid="stop-track-out-of-range"
      >
        <span class="stop-track__out-of-range-label">
          範囲外 Stop（位置編集は Stop 一覧のみ）:
        </span>
        <div class="stop-track__out-of-range-chips">
          <button
            v-for="item in outOfRangeTrackStops"
            :key="item.id"
            type="button"
            class="stop-track__out-chip"
            :class="{ 'stop-track__out-chip--selected': item.isSelected }"
            :data-side="item.side"
            :data-testid="`track-out-of-range-stop-${item.id}`"
            @click="emit('select:stop', item.id)"
          >
            <span class="stop-track__out-swatch checkerboard-bg" aria-hidden="true">
              <span
                class="stop-track__out-swatch-fill"
                :style="{ backgroundColor: item.cssColor }"
              />
            </span>
            <span>{{ item.side === 'below' ? '< 0%' : '> 100%' }}</span>
            <span class="stop-track__out-val">{{ item.displayText }}</span>
          </button>
        </div>
      </div>

      <p
        v-if="kind === 'conic' && hasOmittedStopPosition"
        class="stop-track__fallback-note"
        data-testid="stop-track-omitted-note"
      >
        位置省略 (auto) の Stop
        があるため、元の指定を保持してトラック上のドラッグ対象外にしています。
      </p>

      <p
        v-if="resolvedFallbackNote"
        class="stop-track__fallback-note"
        data-testid="stop-track-fallback-note"
      >
        {{ resolvedFallbackNote }}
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

.stop-track__out-of-range {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid rgb(251 191 36 / 0.45);
  border-radius: var(--radius-sm);
  background-color: var(--color-surface-subtle);
}

.stop-track__out-of-range-label {
  font-size: 0.7rem;
  color: var(--color-warning);
  line-height: 1.35;
}

.stop-track__out-of-range-chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2xs);
}

.stop-track__out-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  min-height: 1.625rem;
  padding: 2px var(--space-xs);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
  color: var(--color-text-subtle);
  font-family: var(--font-mono);
  font-size: 0.7rem;
  cursor: pointer;
}

.stop-track__out-chip--selected {
  border-color: var(--color-accent);
  color: var(--color-text);
}

.stop-track__out-swatch {
  position: relative;
  display: inline-block;
  width: 0.75rem;
  height: 0.75rem;
  border-radius: 2px;
  overflow: hidden;
  border: 1px solid var(--color-border-strong);
}

.stop-track__out-swatch-fill {
  position: absolute;
  inset: 0;
}

.stop-track__out-val {
  color: var(--color-text);
  font-weight: 600;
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

  .stop-track__out-chip {
    min-height: var(--size-touch-target);
    padding: 0 var(--space-sm);
  }
}
</style>
