<script setup lang="ts">
import type { ColorStop, LinearDirection } from '@gradator/core';
import { computed, onBeforeUnmount, ref } from 'vue';
import { formatColorCss, normalizeHue } from '../../lib/color-adapter.ts';
import {
  CANVAS_HANDLE_HIT_RADIUS,
  computeAngleFromCenter,
  computeLinearGradientLine,
  distancePointToSegment,
  getStopPointOnLine,
  projectPointToLinearPercent,
  resolveLinearAngleDegrees,
  snapAngleDegrees,
  snapPercent,
  type Point2D,
  type Rect2D,
} from '../../lib/linear-geometry.ts';
import { getStopPercent, type RepeatingPeriodInfo } from '../../lib/stop-helpers.ts';
import { createGestureId } from '../ui/gesture-id.ts';

interface LinearCanvasGuideProps {
  stageWidth: number;
  stageHeight: number;
  previewRect: Rect2D;
  angleHandleOffset: number;
  direction: LinearDirection | undefined;
  repeating: boolean;
  repeatingPeriod: RepeatingPeriodInfo | null;
  colorStops: readonly ColorStop[];
  selectedStopId: string | null;
  canRemoveStop: boolean;
}

const props = defineProps<LinearCanvasGuideProps>();

const emit = defineEmits<{
  'update:angle': [degrees: number, gestureId: number];
  'commit:angle': [degrees: number, gestureId: number];
  'cancel:angle': [gestureId: number];
  'select:stop': [stopId: string];
  'update:stopPosition': [stopId: string, percent: number, gestureId: number];
  'commit:stopPosition': [stopId: string, percent: number, gestureId: number];
  'cancel:stopPosition': [stopId: string, gestureId: number];
  'add:stopAt': [percent: number];
  'remove:stop': [stopId: string];
}>();

interface AngleDragState {
  readonly kind: 'angle';
  readonly pointerId: number;
  readonly gestureId: number;
  readonly captureEl: Element;
  lastValue: number;
  hasLiveUpdate: boolean;
}

interface StopDragState {
  readonly kind: 'stop';
  readonly stopId: string;
  readonly pointerId: number;
  readonly gestureId: number;
  readonly captureEl: Element;
  lastValue: number;
  hasLiveUpdate: boolean;
}

interface LineTapState {
  readonly kind: 'line-tap';
  readonly pointerId: number;
  readonly captureEl: Element;
  readonly startX: number;
  readonly startY: number;
  moved: boolean;
}

type ActiveCanvasInteraction = AngleDragState | StopDragState | LineTapState;

const LINE_TAP_THRESHOLD_PX = 4;
const LINE_HIT_STROKE_HALF_WIDTH = 9;

const svgRef = ref<SVGSVGElement | null>(null);
let activeInteraction: ActiveCanvasInteraction | null = null;
let removeLineFallbackListeners: (() => void) | null = null;

const resolvedAngle = computed(() =>
  resolveLinearAngleDegrees(props.direction, props.previewRect.width, props.previewRect.height),
);

const line = computed(() =>
  computeLinearGradientLine(props.previewRect, resolvedAngle.value, props.angleHandleOffset),
);

const repeatingSegment = computed(() => {
  if (!props.repeating || !props.repeatingPeriod || !line.value) {
    return null;
  }
  const start = getStopPointOnLine(line.value, props.repeatingPeriod.startPercent);
  const end = getStopPointOnLine(line.value, props.repeatingPeriod.endPercent);
  return {
    start,
    end,
    isDegenerate: props.repeatingPeriod.isDegenerate,
  };
});

interface StopHandleViewModel {
  readonly id: string;
  readonly index: number;
  readonly percent: number;
  readonly point: Point2D;
  readonly cssColor: string;
  readonly isSelected: boolean;
}

const orderedStopHandles = computed<readonly StopHandleViewModel[]>(() => {
  const currentLine = line.value;
  if (!currentLine) {
    return [];
  }
  const items: StopHandleViewModel[] = [];
  for (let i = 0; i < props.colorStops.length; i += 1) {
    const stop = props.colorStops[i];
    const percent = getStopPercent(stop);
    if (percent === null) {
      continue;
    }
    items.push({
      id: stop.id,
      index: i,
      percent,
      point: getStopPointOnLine(currentLine, percent),
      cssColor: formatColorCss(stop.color),
      isSelected: stop.id === props.selectedStopId,
    });
  }
  // Paint non-selected handles first, selected handle last so it stays on top when overlapping
  return [...items.filter((item) => !item.isSelected), ...items.filter((item) => item.isSelected)];
});

function getStagePoint(event: PointerEvent): Point2D | null {
  const svg = svgRef.value;
  if (!svg) {
    return null;
  }
  const rect = svg.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}

function setCaptureSafely(el: Element, pointerId: number): boolean {
  try {
    el.setPointerCapture(pointerId);
    return el.hasPointerCapture(pointerId);
  } catch {
    return false;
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

function clearLineFallbackListeners(): void {
  if (removeLineFallbackListeners !== null) {
    removeLineFallbackListeners();
    removeLineFallbackListeners = null;
  }
}

function attachLineFallbackListeners(pointerId: number): void {
  clearLineFallbackListeners();
  if (typeof window === 'undefined') {
    return;
  }
  const onWindowEnd = (event: PointerEvent): void => {
    if (event.pointerId !== pointerId) {
      return;
    }
    if (activeInteraction?.kind === 'line-tap' && activeInteraction.pointerId === pointerId) {
      activeInteraction = null;
    }
    clearLineFallbackListeners();
  };
  window.addEventListener('pointerup', onWindowEnd, false);
  window.addEventListener('pointercancel', onWindowEnd, false);
  removeLineFallbackListeners = () => {
    window.removeEventListener('pointerup', onWindowEnd, false);
    window.removeEventListener('pointercancel', onWindowEnd, false);
  };
}

function handleAnglePointerDown(event: PointerEvent): void {
  if (event.button !== 0 && event.pointerType === 'mouse') {
    return;
  }
  if (activeInteraction !== null) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();

  const target = event.currentTarget as Element;
  setCaptureSafely(target, event.pointerId);
  if (target instanceof SVGElement || target instanceof HTMLElement) {
    target.focus();
  }

  activeInteraction = {
    kind: 'angle',
    pointerId: event.pointerId,
    gestureId: createGestureId(),
    captureEl: target,
    lastValue: resolvedAngle.value,
    hasLiveUpdate: false,
  };
}

function handleAnglePointerMove(event: PointerEvent): void {
  if (
    activeInteraction === null ||
    activeInteraction.kind !== 'angle' ||
    activeInteraction.pointerId !== event.pointerId ||
    !line.value
  ) {
    return;
  }
  const point = getStagePoint(event);
  if (!point) {
    return;
  }
  const rawDegrees = computeAngleFromCenter(line.value.center, point, activeInteraction.lastValue);
  const nextDegrees = snapAngleDegrees(rawDegrees, event.shiftKey ? 15 : 1);
  activeInteraction.lastValue = nextDegrees;
  activeInteraction.hasLiveUpdate = true;
  emit('update:angle', nextDegrees, activeInteraction.gestureId);
}

function handleAnglePointerUp(event: PointerEvent): void {
  if (
    activeInteraction === null ||
    activeInteraction.kind !== 'angle' ||
    activeInteraction.pointerId !== event.pointerId
  ) {
    return;
  }
  const finished = activeInteraction;
  activeInteraction = null;
  releaseCaptureSafely(finished.captureEl, finished.pointerId);
  if (finished.hasLiveUpdate) {
    emit('commit:angle', finished.lastValue, finished.gestureId);
  }
}

function handleAnglePointerCancel(event: PointerEvent): void {
  if (
    activeInteraction === null ||
    activeInteraction.kind !== 'angle' ||
    activeInteraction.pointerId !== event.pointerId
  ) {
    return;
  }
  const canceled = activeInteraction;
  activeInteraction = null;
  releaseCaptureSafely(canceled.captureEl, canceled.pointerId);
  if (canceled.hasLiveUpdate) {
    emit('cancel:angle', canceled.gestureId);
  }
}

function handleAngleLostPointerCapture(event: PointerEvent): void {
  if (
    activeInteraction === null ||
    activeInteraction.kind !== 'angle' ||
    activeInteraction.pointerId !== event.pointerId
  ) {
    return;
  }
  const finished = activeInteraction;
  activeInteraction = null;
  if (finished.hasLiveUpdate) {
    emit('commit:angle', finished.lastValue, finished.gestureId);
  }
}

function handleAngleKeyDown(event: KeyboardEvent): void {
  const step = event.shiftKey ? 15 : 1;
  let nextDegrees: number | null = null;

  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowUp':
      nextDegrees = normalizeHue(resolvedAngle.value + step);
      break;
    case 'ArrowLeft':
    case 'ArrowDown':
      nextDegrees = normalizeHue(resolvedAngle.value - step);
      break;
    case 'Home':
      nextDegrees = 0;
      break;
    default:
      return;
  }

  event.preventDefault();
  if (Object.is(nextDegrees, resolvedAngle.value)) {
    return;
  }
  const gestureId = createGestureId();
  emit('update:angle', nextDegrees, gestureId);
  emit('commit:angle', nextDegrees, gestureId);
}

function handleStopPointerDown(stop: StopHandleViewModel, event: PointerEvent): void {
  if (event.button !== 0 && event.pointerType === 'mouse') {
    return;
  }
  if (activeInteraction !== null) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();

  emit('select:stop', stop.id);

  const target = event.currentTarget as Element;
  setCaptureSafely(target, event.pointerId);
  if (target instanceof SVGElement || target instanceof HTMLElement) {
    target.focus();
  }

  activeInteraction = {
    kind: 'stop',
    stopId: stop.id,
    pointerId: event.pointerId,
    gestureId: createGestureId(),
    captureEl: target,
    lastValue: stop.percent,
    hasLiveUpdate: false,
  };
}

function handleStopPointerMove(event: PointerEvent): void {
  if (
    activeInteraction === null ||
    activeInteraction.kind !== 'stop' ||
    activeInteraction.pointerId !== event.pointerId ||
    !line.value
  ) {
    return;
  }
  const point = getStagePoint(event);
  if (!point) {
    return;
  }
  const projected = projectPointToLinearPercent(line.value, point, { clamp: true });
  const nextPercent = snapPercent(projected, event.shiftKey ? 5 : 1);
  activeInteraction.lastValue = nextPercent;
  activeInteraction.hasLiveUpdate = true;
  emit('update:stopPosition', activeInteraction.stopId, nextPercent, activeInteraction.gestureId);
}

function handleStopPointerUp(event: PointerEvent): void {
  if (
    activeInteraction === null ||
    activeInteraction.kind !== 'stop' ||
    activeInteraction.pointerId !== event.pointerId
  ) {
    return;
  }
  const finished = activeInteraction;
  activeInteraction = null;
  releaseCaptureSafely(finished.captureEl, finished.pointerId);
  if (finished.hasLiveUpdate) {
    emit('commit:stopPosition', finished.stopId, finished.lastValue, finished.gestureId);
  }
}

function handleStopPointerCancel(event: PointerEvent): void {
  if (
    activeInteraction === null ||
    activeInteraction.kind !== 'stop' ||
    activeInteraction.pointerId !== event.pointerId
  ) {
    return;
  }
  const canceled = activeInteraction;
  activeInteraction = null;
  releaseCaptureSafely(canceled.captureEl, canceled.pointerId);
  if (canceled.hasLiveUpdate) {
    emit('cancel:stopPosition', canceled.stopId, canceled.gestureId);
  }
}

function handleStopLostPointerCapture(event: PointerEvent): void {
  if (
    activeInteraction === null ||
    activeInteraction.kind !== 'stop' ||
    activeInteraction.pointerId !== event.pointerId
  ) {
    return;
  }
  const finished = activeInteraction;
  activeInteraction = null;
  if (finished.hasLiveUpdate) {
    emit('commit:stopPosition', finished.stopId, finished.lastValue, finished.gestureId);
  }
}

function handleStopKeyDown(stop: StopHandleViewModel, event: KeyboardEvent): void {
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

function handleLinePointerDown(event: PointerEvent): void {
  if (event.button !== 0 && event.pointerType === 'mouse') {
    return;
  }
  if (activeInteraction !== null) {
    return;
  }
  event.stopPropagation();

  const target = event.currentTarget as Element;
  const captured = setCaptureSafely(target, event.pointerId);
  if (!captured) {
    attachLineFallbackListeners(event.pointerId);
  }

  activeInteraction = {
    kind: 'line-tap',
    pointerId: event.pointerId,
    captureEl: target,
    startX: event.clientX,
    startY: event.clientY,
    moved: false,
  };
}

function handleLinePointerMove(event: PointerEvent): void {
  if (
    activeInteraction === null ||
    activeInteraction.kind !== 'line-tap' ||
    activeInteraction.pointerId !== event.pointerId
  ) {
    return;
  }
  const dist = Math.hypot(
    event.clientX - activeInteraction.startX,
    event.clientY - activeInteraction.startY,
  );
  if (dist > LINE_TAP_THRESHOLD_PX) {
    activeInteraction.moved = true;
  }
}

function handleLinePointerUp(event: PointerEvent): void {
  if (
    activeInteraction === null ||
    activeInteraction.kind !== 'line-tap' ||
    activeInteraction.pointerId !== event.pointerId
  ) {
    return;
  }
  const tap = activeInteraction;
  activeInteraction = null;
  clearLineFallbackListeners();
  releaseCaptureSafely(tap.captureEl, tap.pointerId);

  const releaseDist = Math.hypot(event.clientX - tap.startX, event.clientY - tap.startY);
  if (tap.moved || releaseDist > LINE_TAP_THRESHOLD_PX || !line.value) {
    return;
  }
  const point = getStagePoint(event);
  if (!point) {
    return;
  }
  if (
    point.x < 0 ||
    point.x > props.stageWidth ||
    point.y < 0 ||
    point.y > props.stageHeight ||
    distancePointToSegment(point, line.value.start, line.value.end) > LINE_HIT_STROKE_HALF_WIDTH
  ) {
    return;
  }
  const projected = projectPointToLinearPercent(line.value, point, { clamp: true });
  const snapped = snapPercent(projected, event.shiftKey ? 5 : 1);
  emit('add:stopAt', snapped);
}

function handleLinePointerCancel(event: PointerEvent): void {
  if (
    activeInteraction !== null &&
    activeInteraction.kind === 'line-tap' &&
    activeInteraction.pointerId === event.pointerId
  ) {
    const tap = activeInteraction;
    activeInteraction = null;
    clearLineFallbackListeners();
    releaseCaptureSafely(tap.captureEl, tap.pointerId);
  }
}

function handleLineLostPointerCapture(event: PointerEvent): void {
  if (
    activeInteraction !== null &&
    activeInteraction.kind === 'line-tap' &&
    activeInteraction.pointerId === event.pointerId
  ) {
    activeInteraction = null;
    clearLineFallbackListeners();
  }
}

onBeforeUnmount(() => {
  clearLineFallbackListeners();
  if (activeInteraction === null) {
    return;
  }
  const pending = activeInteraction;
  activeInteraction = null;
  if (pending.kind === 'angle' && pending.hasLiveUpdate) {
    emit('commit:angle', pending.lastValue, pending.gestureId);
  } else if (pending.kind === 'stop' && pending.hasLiveUpdate) {
    emit('commit:stopPosition', pending.stopId, pending.lastValue, pending.gestureId);
  }
});
</script>

<template>
  <svg
    v-if="line"
    ref="svgRef"
    class="linear-guide"
    :viewBox="`0 0 ${stageWidth} ${stageHeight}`"
    :width="stageWidth"
    :height="stageHeight"
    data-testid="linear-canvas-guide"
    aria-label="linear-gradient 編集ガイド"
  >
    <!-- Exterior dashed extension segments (outside preview rectangle) -->
    <line
      v-if="line.hasStartOvershoot"
      :x1="line.start.x"
      :y1="line.start.y"
      :x2="line.innerStart.x"
      :y2="line.innerStart.y"
      class="linear-guide__ext-line"
      data-testid="canvas-ext-start"
    />
    <line
      v-if="line.hasEndOvershoot"
      :x1="line.innerEnd.x"
      :y1="line.innerEnd.y"
      :x2="line.end.x"
      :y2="line.end.y"
      class="linear-guide__ext-line"
      data-testid="canvas-ext-end"
    />

    <!-- Interior solid direction line (shadow halo + crisp foreground) -->
    <line
      :x1="line.innerStart.x"
      :y1="line.innerStart.y"
      :x2="line.innerEnd.x"
      :y2="line.innerEnd.y"
      class="linear-guide__line-halo"
    />
    <line
      :x1="line.innerStart.x"
      :y1="line.innerStart.y"
      :x2="line.innerEnd.x"
      :y2="line.innerEnd.y"
      class="linear-guide__line"
      data-testid="canvas-direction-line"
    />

    <!-- Repeating base-cycle highlight along direction line -->
    <line
      v-if="repeatingSegment && !repeatingSegment.isDegenerate"
      :x1="repeatingSegment.start.x"
      :y1="repeatingSegment.start.y"
      :x2="repeatingSegment.end.x"
      :y2="repeatingSegment.end.y"
      class="linear-guide__repeating-span"
      data-testid="canvas-repeating-period"
    />

    <!-- Non-interactive 0% start anchor marker -->
    <circle
      :cx="line.start.x"
      :cy="line.start.y"
      r="4"
      class="linear-guide__start-marker"
      aria-hidden="true"
    />

    <!-- Stem connecting 100% endpoint to outward-offset angle handle -->
    <line
      :x1="line.end.x"
      :y1="line.end.y"
      :x2="line.angleHandle.x"
      :y2="line.angleHandle.y"
      class="linear-guide__angle-stem"
    />

    <!-- Transparent hit line for adding a new stop on empty direction-line clicks -->
    <line
      :x1="line.start.x"
      :y1="line.start.y"
      :x2="line.end.x"
      :y2="line.end.y"
      class="linear-guide__hit-line"
      data-testid="canvas-direction-hit-line"
      @pointerdown="handleLinePointerDown"
      @pointermove="handleLinePointerMove"
      @pointerup="handleLinePointerUp"
      @pointercancel="handleLinePointerCancel"
      @lostpointercapture="handleLineLostPointerCapture"
    />

    <!-- Square colored stop handles (circular 18px hit target disjoint from 40px-offset angle handle) -->
    <g
      v-for="handle in orderedStopHandles"
      :key="handle.id"
      class="linear-guide__stop-handle"
      :class="{ 'linear-guide__stop-handle--selected': handle.isSelected }"
      :transform="`translate(${handle.point.x}, ${handle.point.y})`"
      role="slider"
      tabindex="0"
      :aria-label="`Canvas ストップ ${handle.index + 1} の位置`"
      :aria-valuemin="0"
      :aria-valuemax="100"
      :aria-valuenow="Math.round(handle.percent)"
      :aria-valuetext="`${Math.round(handle.percent)}%`"
      :data-selected="handle.isSelected ? 'true' : 'false'"
      :data-testid="`canvas-stop-handle-${handle.id}`"
      @pointerdown="handleStopPointerDown(handle, $event)"
      @pointermove="handleStopPointerMove"
      @pointerup="handleStopPointerUp"
      @pointercancel="handleStopPointerCancel"
      @lostpointercapture="handleStopLostPointerCapture"
      @keydown="handleStopKeyDown(handle, $event)"
    >
      <circle :r="CANVAS_HANDLE_HIT_RADIUS" class="linear-guide__hit-target" />
      <rect x="-10" y="-10" width="20" height="20" rx="4" class="linear-guide__stop-frame" />
      <rect
        x="-7"
        y="-7"
        width="14"
        height="14"
        rx="2.5"
        :fill="handle.cssColor"
        class="linear-guide__stop-swatch"
      />
    </g>

    <!-- Outward-offset circular angle handle rendered on top layer & disjoint from 100% stop handle -->
    <g
      class="linear-guide__angle-handle"
      :transform="`translate(${line.angleHandle.x}, ${line.angleHandle.y})`"
      role="slider"
      tabindex="0"
      aria-label="Canvas グラデーション角度ハンドル"
      :aria-valuemin="0"
      :aria-valuemax="359"
      :aria-valuenow="Math.round(resolvedAngle)"
      :aria-valuetext="`${Math.round(resolvedAngle)}度`"
      data-testid="canvas-angle-handle"
      @pointerdown="handleAnglePointerDown"
      @pointermove="handleAnglePointerMove"
      @pointerup="handleAnglePointerUp"
      @pointercancel="handleAnglePointerCancel"
      @lostpointercapture="handleAngleLostPointerCapture"
      @keydown="handleAngleKeyDown"
    >
      <circle :r="CANVAS_HANDLE_HIT_RADIUS" class="linear-guide__hit-target" />
      <circle r="9" class="linear-guide__angle-knob" />
      <circle r="3" class="linear-guide__angle-dot" />
    </g>
  </svg>
</template>

<style scoped>
.linear-guide {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  overflow: visible;
  user-select: none;
}

.linear-guide__line-halo {
  stroke: rgb(17 19 24 / 0.72);
  stroke-width: 4;
  stroke-linecap: round;
  pointer-events: none;
}

.linear-guide__line {
  stroke: rgb(232 234 240 / 0.92);
  stroke-width: 1.75;
  stroke-linecap: round;
  pointer-events: none;
}

.linear-guide__ext-line {
  stroke: rgb(232 234 240 / 0.48);
  stroke-width: 1.5;
  stroke-dasharray: 4 4;
  stroke-linecap: round;
  pointer-events: none;
}

.linear-guide__repeating-span {
  stroke: var(--color-accent);
  stroke-width: 4;
  stroke-linecap: round;
  opacity: 0.9;
  pointer-events: none;
}

.linear-guide__start-marker {
  fill: var(--color-canvas);
  stroke: rgb(232 234 240 / 0.75);
  stroke-width: 1.5;
  pointer-events: none;
}

.linear-guide__angle-stem {
  stroke: rgb(232 234 240 / 0.75);
  stroke-width: 1.5;
  stroke-dasharray: 2 2;
  pointer-events: none;
}

.linear-guide__hit-line {
  stroke: transparent;
  stroke-width: 18;
  pointer-events: stroke;
  cursor: copy;
  touch-action: none;
}

.linear-guide__hit-target {
  fill: transparent;
  pointer-events: all;
}

.linear-guide__angle-handle {
  pointer-events: all;
  cursor: grab;
  touch-action: none;
  outline: none;
}

.linear-guide__angle-handle:active {
  cursor: grabbing;
}

.linear-guide__angle-knob {
  fill: var(--color-surface);
  stroke: var(--color-text);
  stroke-width: 2;
}

.linear-guide__angle-dot {
  fill: var(--color-accent);
}

.linear-guide__angle-handle:hover .linear-guide__angle-knob,
.linear-guide__angle-handle:focus-visible .linear-guide__angle-knob {
  stroke: var(--color-accent);
  stroke-width: 2.5;
}

.linear-guide__stop-handle {
  pointer-events: all;
  cursor: grab;
  touch-action: none;
  outline: none;
}

.linear-guide__stop-handle:active {
  cursor: grabbing;
}

.linear-guide__stop-frame {
  fill: var(--color-canvas);
  stroke: var(--color-text);
  stroke-width: 2;
}

.linear-guide__stop-handle--selected .linear-guide__stop-frame,
.linear-guide__stop-handle:focus-visible .linear-guide__stop-frame {
  stroke: var(--color-accent);
  stroke-width: 2.5;
}

.linear-guide__stop-swatch {
  stroke: rgb(17 19 24 / 0.5);
  stroke-width: 1;
}
</style>
