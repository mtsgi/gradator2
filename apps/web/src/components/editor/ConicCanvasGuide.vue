<script setup lang="ts">
import {
  gradientPosition,
  percentage,
  positionValue,
  type Angle,
  type AnglePercentage,
  type ColorStop,
  type ConicGradient,
  type GradientPosition,
} from '@gradator/core';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { formatColorCss } from '../../lib/color-adapter.ts';
import {
  advanceConicStartAngleDrag,
  advanceConicStopDrag,
  buildConicRepeatingArc,
  computeConicGeometry,
  computeConicHandleLayout,
  createConicPosition,
  createConicStartAngleDragTracker,
  createConicStopDragTracker,
  formatConicNumber,
  formatStopPositionText,
  getConicDragStep,
  getConicUnitPeriod,
  projectPointToConicRingPercent,
  snapConicUnitValue,
  wrapAngleInUnit,
  type ConicRepeatingPeriodInfo,
  type ConicStartAngleDragTracker,
  type ConicStopDragTracker,
  type ConicStopHandleLayout,
} from '../../lib/conic-geometry.ts';
import type { Point2D, Rect2D } from '../../lib/linear-geometry.ts';
import {
  createPointerFallbackController,
  focusWithoutScroll,
  releaseCaptureSafely,
  setCaptureSafely,
} from '../../lib/pointer-capture.ts';
import {
  computeRelativeCenterDrag,
  roundTo2Decimals,
  type CenterDragOrigin,
} from '../../lib/radial-geometry.ts';
import { createGestureId } from '../ui/gesture-id.ts';

interface ConicCanvasGuideProps {
  stageWidth: number;
  stageHeight: number;
  previewRect: Rect2D;
  gradient: ConicGradient;
  repeating: boolean;
  conicRepeatingPeriod: ConicRepeatingPeriodInfo | null;
  colorStops: readonly ColorStop[];
  selectedStopId: string | null;
  canRemoveStop: boolean;
}

const props = defineProps<ConicCanvasGuideProps>();

const emit = defineEmits<{
  'update:center': [position: GradientPosition, gestureId: number];
  'commit:center': [position: GradientPosition, gestureId: number];
  'cancel:center': [gestureId: number];
  'update:startAngle': [angle: Angle, gestureId: number];
  'commit:startAngle': [angle: Angle, gestureId: number];
  'cancel:startAngle': [gestureId: number];
  'select:stop': [stopId: string];
  'update:stopPositionValue': [stopId: string, position: AnglePercentage, gestureId: number];
  'commit:stopPositionValue': [stopId: string, position: AnglePercentage, gestureId: number];
  'cancel:stopPositionValue': [stopId: string, gestureId: number];
  'add:stopAt': [percent: number];
  'remove:stop': [stopId: string];
}>();

interface CenterDragState {
  readonly kind: 'center';
  readonly pointerId: number;
  readonly gestureId: number;
  readonly captureEl: Element;
  readonly origin: CenterDragOrigin;
  lastPosition: GradientPosition;
  hasLiveUpdate: boolean;
}

interface StartAngleDragState {
  readonly kind: 'start-angle';
  readonly pointerId: number;
  readonly gestureId: number;
  readonly captureEl: Element;
  readonly tracker: ConicStartAngleDragTracker;
  lastAngle: Angle;
  hasLiveUpdate: boolean;
}

interface StopDragState {
  readonly kind: 'stop';
  readonly stopId: string;
  readonly pointerId: number;
  readonly gestureId: number;
  readonly captureEl: Element;
  readonly tracker: ConicStopDragTracker;
  lastPosition: AnglePercentage;
  hasLiveUpdate: boolean;
}

interface RingTapState {
  readonly kind: 'ring-tap';
  readonly pointerId: number;
  readonly captureEl: Element;
  readonly startX: number;
  readonly startY: number;
  readonly center: Point2D;
  readonly ringRadius: number;
  readonly startAngleDegrees: number;
  moved: boolean;
}

type ActiveConicInteraction = CenterDragState | StartAngleDragState | StopDragState | RingTapState;

const RING_TAP_THRESHOLD_PX = 4;
const RING_HIT_HALF_WIDTH = 14;

let nextClipId = 0;
const previewClipId = `conic-preview-clip-${++nextClipId}`;

const svgRef = ref<SVGSVGElement | null>(null);
const isCoarsePointer = ref(false);
let coarseMediaQuery: MediaQueryList | null = null;
let activeInteraction: ActiveConicInteraction | null = null;

function handleCoarseMediaChange(event: MediaQueryListEvent): void {
  isCoarsePointer.value = event.matches;
}

onMounted(() => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    coarseMediaQuery = window.matchMedia('(pointer: coarse)');
    isCoarsePointer.value = coarseMediaQuery.matches;
    coarseMediaQuery.addEventListener('change', handleCoarseMediaChange);
  }
});

const geometry = computed(() =>
  computeConicGeometry(props.gradient, props.previewRect, props.stageWidth, props.stageHeight),
);

const layout = computed(() => {
  const geom = geometry.value;
  if (!geom.calculable) {
    return null;
  }
  return computeConicHandleLayout(
    geom,
    props.previewRect,
    props.stageWidth,
    props.stageHeight,
    props.colorStops,
    props.selectedStopId,
    { coarsePointer: isCoarsePointer.value },
  );
});

const colorStopColorMap = computed(() => {
  const map = new Map<string, string>();
  for (const stop of props.colorStops) {
    map.set(stop.id, formatColorCss(stop.color));
  }
  return map;
});

const repeatingArc = computed(() => {
  const geom = geometry.value;
  const currentLayout = layout.value;
  if (!props.repeating || !geom.calculable || !currentLayout) {
    return null;
  }
  if (geom.isCenterOutsideStage || geom.isStageTooNarrow) {
    return null;
  }
  return buildConicRepeatingArc(
    geom.center,
    currentLayout.nominalStopRadius,
    geom.startAngleDegrees,
    props.conicRepeatingPeriod,
  );
});

const centerAriaValueText = computed(() => {
  const geom = geometry.value;
  if (!geom.calculable) {
    return '計算不可';
  }
  return `X ${geom.positionX.displayText}, Y ${geom.positionY.displayText}`;
});

const startAngleAriaValueText = computed(() => {
  const geom = geometry.value;
  if (!geom.calculable) {
    return '計算不可';
  }
  if (props.gradient.angle !== undefined) {
    return formatStopPositionText(props.gradient.angle);
  }
  return `${Math.round(geom.startAngleDegrees)}deg（省略時）`;
});

const statusMessages = computed<readonly string[]>(() => {
  const geom = geometry.value;
  if (!geom.calculable) {
    if (geom.reason === 'unsupported-unit') {
      const units = geom.unsupportedUnits.join(', ');
      return [
        `相対単位（${units}）を含むため Canvas ガイドを制限中です。Inspector・CSS 出力で元の値を保持します。`,
      ];
    }
    return ['現在の設定では Canvas ガイドを計算できません。Inspector から調整してください。'];
  }

  if (geom.isCenterOutsideStage) {
    return [
      '中心位置が表示範囲外のため Canvas ガイドを制限中です。Inspector から調整または中央へ戻せます。',
    ];
  }

  if (geom.isStageTooNarrow) {
    return [
      '表示領域が狭いため誤操作防止として Canvas ガイドを制限中です。Inspector / Stop 一覧から編集してください。',
    ];
  }

  const messages: string[] = [];
  const currentLayout = layout.value;

  if (currentLayout?.hasUnresolvableStopCollision || currentLayout?.hasStartAngleCollision) {
    messages.push(
      'ハンドルが密集またはクランプにより重複したため、重なったハンドルの Canvas ドラッグを無効化し Inspector / Stop 一覧へフォールバックしています。',
    );
  }

  if (!geom.canDragCenter) {
    messages.push(
      '中心位置に % 以外の表現が含まれるため中心ドラッグを制限中です（Inspector から換算・編集できます）。',
    );
  }

  if (props.repeating && props.conicRepeatingPeriod !== null) {
    const period = props.conicRepeatingPeriod;
    if (period.status === 'degenerate') {
      messages.push('Repeating の基準周期が 0%（縮退）のため周期円弧を省略しています。');
    } else if (period.status === 'out-of-range') {
      const startText =
        period.startPercent !== null ? `${formatConicNumber(period.startPercent, 2)}%` : '?';
      const endText =
        period.endPercent !== null ? `${formatConicNumber(period.endPercent, 2)}%` : '?';
      messages.push(
        `Repeating の基準周期（${startText}〜${endText}）が 0〜100% の範囲外のため、周期円弧の描画を省略し状態表示へ切り替えています。`,
      );
    } else if (period.status === 'uncalculable') {
      messages.push('Repeating の基準周期を算出できないため周期円弧を省略しています。');
    }
  }

  if (currentLayout && currentLayout.outOfRangeStops.length > 0) {
    const listText = currentLayout.outOfRangeStops.map((s) => s.displayText).join(', ');
    messages.push(
      `範囲外の Stop（${listText}）は折り返し表示せず、Stop 一覧でのみ位置編集できます。`,
    );
  }

  if (currentLayout && currentLayout.omittedStops.length > 0) {
    messages.push(
      `位置省略 (auto) の Stop が ${currentLayout.omittedStops.length} 件あります（元の指定を保持するため Canvas 上ではドラッグ対象外です）。`,
    );
  }

  return messages;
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

function finalizeInteraction(mode: 'commit' | 'cancel' | 'lost-capture' | 'resize'): void {
  if (activeInteraction === null) {
    return;
  }
  const current = activeInteraction;
  activeInteraction = null;
  fallbackController.clear();
  if (mode !== 'lost-capture') {
    releaseCaptureSafely(current.captureEl, current.pointerId);
  }

  if (current.kind === 'ring-tap') {
    return;
  }
  if (!current.hasLiveUpdate) {
    return;
  }

  if (mode === 'cancel') {
    if (current.kind === 'center') {
      emit('cancel:center', current.gestureId);
    } else if (current.kind === 'start-angle') {
      emit('cancel:startAngle', current.gestureId);
    } else {
      emit('cancel:stopPositionValue', current.stopId, current.gestureId);
    }
    return;
  }

  if (current.kind === 'center') {
    emit('commit:center', current.lastPosition, current.gestureId);
  } else if (current.kind === 'start-angle') {
    emit('commit:startAngle', current.lastAngle, current.gestureId);
  } else {
    emit('commit:stopPositionValue', current.stopId, current.lastPosition, current.gestureId);
  }
}

// Safely terminate an active drag if viewport/orientation/foldable resize changes stage geometry mid-gesture
watch(
  () =>
    [
      props.previewRect.x,
      props.previewRect.y,
      props.previewRect.width,
      props.previewRect.height,
      props.stageWidth,
      props.stageHeight,
    ] as const,
  ([nx, ny, nw, nh, nsw, nsh], [ox, oy, ow, oh, osw, osh]) => {
    if (activeInteraction === null) {
      return;
    }
    const changed =
      Math.abs(nx - ox) > 0.5 ||
      Math.abs(ny - oy) > 0.5 ||
      Math.abs(nw - ow) > 0.5 ||
      Math.abs(nh - oh) > 0.5 ||
      Math.abs(nsw - osw) > 0.5 ||
      Math.abs(nsh - osh) > 0.5;
    if (changed) {
      finalizeInteraction('resize');
    }
  },
);

function handleCenterPointerDown(event: PointerEvent): void {
  if (event.button !== 0 && event.pointerType === 'mouse') {
    return;
  }
  event.stopPropagation();
  const geom = geometry.value;
  const currentLayout = layout.value;
  if (
    activeInteraction !== null ||
    !geom.calculable ||
    !currentLayout ||
    !currentLayout.centerHandle.canDragOnCanvas
  ) {
    return;
  }
  event.preventDefault();

  const target = event.currentTarget as Element;
  const captureEl = svgRef.value ?? target;
  const captured = setCaptureSafely(captureEl, event.pointerId);
  focusWithoutScroll(target);

  const startX = geom.positionX.exactPercent ?? 50;
  const startY = geom.positionY.exactPercent ?? 50;

  activeInteraction = {
    kind: 'center',
    pointerId: event.pointerId,
    gestureId: createGestureId(),
    captureEl,
    origin: {
      startClientX: event.clientX,
      startClientY: event.clientY,
      startCenterXPct: startX,
      startCenterYPct: startY,
      previewRect: { ...props.previewRect },
      stageWidth: props.stageWidth,
      stageHeight: props.stageHeight,
      stagePadding: currentLayout.metrics.stagePadding,
    },
    lastPosition: gradientPosition(
      positionValue(percentage(startX)),
      positionValue(percentage(startY)),
    ),
    hasLiveUpdate: false,
  };

  if (!captured) {
    fallbackController.attach(event.pointerId);
  }
}

function handleCenterKeyDown(event: KeyboardEvent): void {
  const geom = geometry.value;
  const currentLayout = layout.value;
  if (!geom.calculable || !currentLayout || !currentLayout.centerHandle.canDragOnCanvas) {
    return;
  }
  const step = event.shiftKey ? 5 : 1;
  let nextX = geom.positionX.exactPercent ?? 50;
  let nextY = geom.positionY.exactPercent ?? 50;

  switch (event.key) {
    case 'ArrowLeft':
      nextX = roundTo2Decimals(nextX - step);
      break;
    case 'ArrowRight':
      nextX = roundTo2Decimals(nextX + step);
      break;
    case 'ArrowUp':
      nextY = roundTo2Decimals(nextY - step);
      break;
    case 'ArrowDown':
      nextY = roundTo2Decimals(nextY + step);
      break;
    case 'Home':
      nextX = 50;
      nextY = 50;
      break;
    default:
      return;
  }

  event.preventDefault();
  const nextPosition = gradientPosition(
    positionValue(percentage(nextX)),
    positionValue(percentage(nextY)),
  );
  const gestureId = createGestureId();
  emit('update:center', nextPosition, gestureId);
  emit('commit:center', nextPosition, gestureId);
}

function handleStartAnglePointerDown(event: PointerEvent): void {
  if (event.button !== 0 && event.pointerType === 'mouse') {
    return;
  }
  event.stopPropagation();
  const geom = geometry.value;
  const currentLayout = layout.value;
  if (
    activeInteraction !== null ||
    !geom.calculable ||
    !currentLayout ||
    !currentLayout.startAngleHandle.canDragOnCanvas
  ) {
    return;
  }
  const point = getStagePoint(event);
  if (!point) {
    return;
  }
  event.preventDefault();

  const target = event.currentTarget as Element;
  const captureEl = svgRef.value ?? target;
  const captured = setCaptureSafely(captureEl, event.pointerId);
  focusWithoutScroll(target);

  const tracker = createConicStartAngleDragTracker(
    geom.startAngleDegrees,
    geom.startAngleUnit,
    geom.center,
    point,
  );
  const initialAngle: Angle = props.gradient.angle ?? {
    value: geom.startAngleDegrees,
    unit: 'deg',
  };

  activeInteraction = {
    kind: 'start-angle',
    pointerId: event.pointerId,
    gestureId: createGestureId(),
    captureEl,
    tracker,
    lastAngle: initialAngle,
    hasLiveUpdate: false,
  };

  if (!captured) {
    fallbackController.attach(event.pointerId);
  }
}

function handleStartAngleKeyDown(event: KeyboardEvent): void {
  const geom = geometry.value;
  const currentLayout = layout.value;
  if (!geom.calculable || !currentLayout || !currentLayout.startAngleHandle.canDragOnCanvas) {
    return;
  }
  const unit = geom.startAngleUnit;
  const step = getConicDragStep(unit, event.shiftKey);
  const currentVal = props.gradient.angle?.value ?? 0;

  let nextVal: number | null = null;
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowUp':
      nextVal = wrapAngleInUnit(currentVal + step, unit);
      break;
    case 'ArrowLeft':
    case 'ArrowDown':
      nextVal = wrapAngleInUnit(currentVal - step, unit);
      break;
    case 'Home':
      nextVal = 0;
      break;
    default:
      return;
  }

  event.preventDefault();
  const nextAngle: Angle = {
    value: snapConicUnitValue(nextVal, unit, { wrap: true, step }),
    unit,
  };
  const gestureId = createGestureId();
  emit('update:startAngle', nextAngle, gestureId);
  emit('commit:startAngle', nextAngle, gestureId);
}

function handleStopPointerDown(stop: ConicStopHandleLayout, event: PointerEvent): void {
  if (event.button !== 0 && event.pointerType === 'mouse') {
    return;
  }
  event.stopPropagation();
  const geom = geometry.value;
  if (activeInteraction !== null || !geom.calculable || !stop.canDragOnCanvas) {
    return;
  }
  const point = getStagePoint(event);
  if (!point) {
    return;
  }
  event.preventDefault();

  emit('select:stop', stop.id);

  const target = event.currentTarget as Element;
  // Capture on static SVG root so crossing stops never triggers lostpointercapture
  const captureEl = svgRef.value ?? target;
  const captured = setCaptureSafely(captureEl, event.pointerId);
  focusWithoutScroll(target);

  const tracker = createConicStopDragTracker(
    stop.relativeDegrees,
    stop.position.unit,
    geom.center,
    point,
  );

  activeInteraction = {
    kind: 'stop',
    stopId: stop.id,
    pointerId: event.pointerId,
    gestureId: createGestureId(),
    captureEl,
    tracker,
    lastPosition: stop.position,
    hasLiveUpdate: false,
  };

  if (!captured) {
    fallbackController.attach(event.pointerId);
  }
}

function handleStopKeyDown(stop: ConicStopHandleLayout, event: KeyboardEvent): void {
  if (!stop.canDragOnCanvas) {
    return;
  }

  if (event.key === 'Delete' || event.key === 'Backspace') {
    if (props.canRemoveStop) {
      event.preventDefault();
      emit('remove:stop', stop.id);
    }
    return;
  }

  const unit = stop.position.unit;
  const period = getConicUnitPeriod(unit);
  const step = getConicDragStep(unit, event.shiftKey);

  let rawNext: number | null = null;
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowUp':
      rawNext = stop.position.value + step;
      break;
    case 'ArrowLeft':
    case 'ArrowDown':
      rawNext = stop.position.value - step;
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
        : snapConicUnitValue(rawNext, unit, { clamp: true, step });
  if (Object.is(nextVal, stop.position.value)) {
    return;
  }
  const nextPos = createConicPosition(nextVal, unit);
  emit('select:stop', stop.id);
  const gestureId = createGestureId();
  emit('update:stopPositionValue', stop.id, nextPos, gestureId);
  emit('commit:stopPositionValue', stop.id, nextPos, gestureId);
}

function handleRingPointerDown(event: PointerEvent): void {
  if (event.button !== 0 && event.pointerType === 'mouse') {
    return;
  }
  event.stopPropagation();
  const geom = geometry.value;
  const currentLayout = layout.value;
  if (
    activeInteraction !== null ||
    !geom.calculable ||
    !currentLayout ||
    !currentLayout.canTapRingToAdd
  ) {
    return;
  }

  const target = event.currentTarget as Element;
  const captureEl = svgRef.value ?? target;
  const captured = setCaptureSafely(captureEl, event.pointerId);

  activeInteraction = {
    kind: 'ring-tap',
    pointerId: event.pointerId,
    captureEl,
    startX: event.clientX,
    startY: event.clientY,
    center: { ...geom.center },
    ringRadius: currentLayout.nominalStopRadius,
    startAngleDegrees: geom.startAngleDegrees,
    moved: false,
  };

  if (!captured) {
    fallbackController.attach(event.pointerId);
  }
}

function processPointerMove(event: PointerEvent): void {
  if (activeInteraction === null || activeInteraction.pointerId !== event.pointerId) {
    return;
  }

  if (activeInteraction.kind === 'center') {
    const movedDist = Math.hypot(
      event.clientX - activeInteraction.origin.startClientX,
      event.clientY - activeInteraction.origin.startClientY,
    );
    if (!activeInteraction.hasLiveUpdate && movedDist === 0) {
      return;
    }
    const { xPercent, yPercent } = computeRelativeCenterDrag(
      activeInteraction.origin,
      event.clientX,
      event.clientY,
      event.shiftKey,
    );
    if (!Number.isFinite(xPercent) || !Number.isFinite(yPercent)) {
      return;
    }
    const nextPosition = gradientPosition(
      positionValue(percentage(xPercent)),
      positionValue(percentage(yPercent)),
    );
    activeInteraction.lastPosition = nextPosition;
    activeInteraction.hasLiveUpdate = true;
    emit('update:center', nextPosition, activeInteraction.gestureId);
    return;
  }

  if (activeInteraction.kind === 'start-angle') {
    const point = getStagePoint(event);
    if (!point) {
      return;
    }
    const nextAngle = advanceConicStartAngleDrag(activeInteraction.tracker, point, event.shiftKey);
    if (nextAngle === null) {
      return;
    }
    activeInteraction.lastAngle = nextAngle;
    activeInteraction.hasLiveUpdate = true;
    emit('update:startAngle', nextAngle, activeInteraction.gestureId);
    return;
  }

  if (activeInteraction.kind === 'stop') {
    const point = getStagePoint(event);
    if (!point) {
      return;
    }
    const nextPosition = advanceConicStopDrag(activeInteraction.tracker, point, event.shiftKey);
    if (nextPosition === null) {
      return;
    }
    activeInteraction.lastPosition = nextPosition;
    activeInteraction.hasLiveUpdate = true;
    emit(
      'update:stopPositionValue',
      activeInteraction.stopId,
      nextPosition,
      activeInteraction.gestureId,
    );
    return;
  }

  // ring-tap
  const dist = Math.hypot(
    event.clientX - activeInteraction.startX,
    event.clientY - activeInteraction.startY,
  );
  if (dist > RING_TAP_THRESHOLD_PX) {
    activeInteraction.moved = true;
  }
}

function processPointerUp(event: PointerEvent): void {
  if (activeInteraction === null || activeInteraction.pointerId !== event.pointerId) {
    return;
  }

  if (activeInteraction.kind === 'ring-tap') {
    const tap = activeInteraction;
    activeInteraction = null;
    fallbackController.clear();
    releaseCaptureSafely(tap.captureEl, tap.pointerId);

    const releaseDist = Math.hypot(event.clientX - tap.startX, event.clientY - tap.startY);
    if (tap.moved || releaseDist > RING_TAP_THRESHOLD_PX) {
      return;
    }
    const point = getStagePoint(event);
    if (!point) {
      return;
    }
    if (point.x < 0 || point.x > props.stageWidth || point.y < 0 || point.y > props.stageHeight) {
      return;
    }
    const distFromCenter = Math.hypot(point.x - tap.center.x, point.y - tap.center.y);
    if (Math.abs(distFromCenter - tap.ringRadius) > RING_HIT_HALF_WIDTH) {
      return;
    }
    const snappedPercent = projectPointToConicRingPercent(
      tap.center,
      tap.startAngleDegrees,
      point,
      event.shiftKey,
    );
    if (snappedPercent !== null) {
      emit('add:stopAt', snappedPercent);
    }
    return;
  }

  finalizeInteraction('commit');
}

function processPointerCancel(event: PointerEvent): void {
  if (activeInteraction === null || activeInteraction.pointerId !== event.pointerId) {
    return;
  }
  finalizeInteraction('cancel');
}

const fallbackController = createPointerFallbackController({
  onMove: processPointerMove,
  onUp: processPointerUp,
  onCancel: processPointerCancel,
});

function handleSvgPointerMove(event: PointerEvent): void {
  fallbackController.markHandled(event);
  processPointerMove(event);
}

function handleSvgPointerUp(event: PointerEvent): void {
  fallbackController.markHandled(event);
  processPointerUp(event);
}

function handleSvgPointerCancel(event: PointerEvent): void {
  fallbackController.markHandled(event);
  processPointerCancel(event);
}

function handleSvgLostPointerCapture(event: PointerEvent): void {
  if (activeInteraction === null || activeInteraction.pointerId !== event.pointerId) {
    return;
  }
  finalizeInteraction('lost-capture');
}

onBeforeUnmount(() => {
  coarseMediaQuery?.removeEventListener('change', handleCoarseMediaChange);
  finalizeInteraction('lost-capture');
});
</script>

<template>
  <div class="conic-guide-layer">
    <svg
      ref="svgRef"
      class="conic-guide"
      :viewBox="`0 0 ${stageWidth} ${stageHeight}`"
      :width="stageWidth"
      :height="stageHeight"
      data-testid="conic-canvas-guide"
      aria-label="conic-gradient 編集ガイド"
      @pointermove="handleSvgPointerMove"
      @pointerup="handleSvgPointerUp"
      @pointercancel="handleSvgPointerCancel"
      @lostpointercapture="handleSvgLostPointerCapture"
    >
      <defs>
        <clipPath :id="previewClipId">
          <rect
            :x="previewRect.x"
            :y="previewRect.y"
            :width="previewRect.width"
            :height="previewRect.height"
          />
        </clipPath>
      </defs>

      <template
        v-if="
          geometry.calculable &&
          layout &&
          !geometry.isCenterOutsideStage &&
          !geometry.isStageTooNarrow
        "
      >
        <!-- Outer Stop ring: dashed outside preview rectangle, solid halo + stroke inside -->
        <circle
          :cx="geometry.center.x"
          :cy="geometry.center.y"
          :r="layout.nominalStopRadius"
          class="conic-guide__ring-ext"
          data-testid="canvas-conic-stop-ring-ext"
        />
        <g :clip-path="`url(#${previewClipId})`">
          <circle
            :cx="geometry.center.x"
            :cy="geometry.center.y"
            :r="layout.nominalStopRadius"
            class="conic-guide__ring-halo"
          />
          <circle
            :cx="geometry.center.x"
            :cy="geometry.center.y"
            :r="layout.nominalStopRadius"
            class="conic-guide__ring"
            data-testid="canvas-conic-stop-ring"
          />
        </g>

        <!-- Inner Start Angle orbit ring -->
        <circle
          :cx="geometry.center.x"
          :cy="geometry.center.y"
          :r="layout.startAngleRadius"
          class="conic-guide__start-orbit"
          aria-hidden="true"
        />

        <!-- Seam / Start Angle reference spoke (from Center through Start handle to outer seam) -->
        <line
          :x1="layout.centerHandle.point.x"
          :y1="layout.centerHandle.point.y"
          :x2="layout.startAngleHandle.handlePoint.x"
          :y2="layout.startAngleHandle.handlePoint.y"
          class="conic-guide__start-spoke"
          data-testid="canvas-conic-start-spoke"
        />
        <line
          :x1="layout.startAngleHandle.handlePoint.x"
          :y1="layout.startAngleHandle.handlePoint.y"
          :x2="
            geometry.center.x +
            Math.sin((geometry.startAngleDegrees * Math.PI) / 180) * layout.nominalStopRadius
          "
          :y2="
            geometry.center.y -
            Math.cos((geometry.startAngleDegrees * Math.PI) / 180) * layout.nominalStopRadius
          "
          class="conic-guide__seam-ray"
          aria-hidden="true"
        />

        <!-- Repeating base-period highlight (strictly base period only, no cloned handles) -->
        <g v-if="repeatingArc" data-testid="canvas-repeating-period">
          <circle
            v-if="repeatingArc.kind === 'full-circle'"
            :cx="repeatingArc.center.x"
            :cy="repeatingArc.center.y"
            :r="repeatingArc.radius"
            class="conic-guide__repeating-full"
            data-testid="canvas-conic-repeating-full"
            data-repeating-state="full"
          />
          <template v-else-if="repeatingArc.pathD">
            <path
              :d="repeatingArc.pathD"
              class="conic-guide__repeating-arc-halo"
              aria-hidden="true"
            />
            <path
              :d="repeatingArc.pathD"
              class="conic-guide__repeating-arc"
              data-testid="canvas-conic-repeating-arc"
              :data-arc-segments="repeatingArc.segmentCount"
              data-repeating-state="active"
            />
            <line
              :x1="repeatingArc.startTickInner.x"
              :y1="repeatingArc.startTickInner.y"
              :x2="repeatingArc.startTickOuter.x"
              :y2="repeatingArc.startTickOuter.y"
              class="conic-guide__repeating-tick"
              aria-hidden="true"
            />
            <line
              :x1="repeatingArc.endTickInner.x"
              :y1="repeatingArc.endTickInner.y"
              :x2="repeatingArc.endTickOuter.x"
              :y2="repeatingArc.endTickOuter.y"
              class="conic-guide__repeating-tick"
              aria-hidden="true"
            />
          </template>
        </g>

        <!-- Transparent hit-ring for tapping empty circumference to add a new % Stop -->
        <circle
          v-if="layout.canTapRingToAdd"
          :cx="geometry.center.x"
          :cy="geometry.center.y"
          :r="layout.nominalStopRadius"
          class="conic-guide__hit-ring"
          data-testid="canvas-conic-stop-hit-ring"
          @pointerdown="handleRingPointerDown"
          @contextmenu.prevent
        />

        <!-- Outer Stop handles (in-range explicit stops only; 0% / 100% & duplicate stops separated radially) -->
        <g v-for="handle in layout.stopHandles" :key="handle.id" class="conic-guide__stop-group">
          <line
            v-if="handle.hasRadialOffset || handle.isClamped"
            :x1="handle.anchorPoint.x"
            :y1="handle.anchorPoint.y"
            :x2="handle.handlePoint.x"
            :y2="handle.handlePoint.y"
            class="conic-guide__stop-stem"
            :class="{
              'conic-guide__stop-stem--clamped': handle.isClamped,
              'conic-guide__stop-stem--collision': handle.hasCollision,
            }"
          />
          <circle
            :cx="handle.anchorPoint.x"
            :cy="handle.anchorPoint.y"
            r="2.75"
            class="conic-guide__stop-anchor"
            aria-hidden="true"
          />
          <g
            class="conic-guide__stop-handle"
            :class="{
              'conic-guide__stop-handle--selected': handle.isSelected,
              'conic-guide__handle--disabled': !handle.canDragOnCanvas,
            }"
            :transform="`translate(${handle.handlePoint.x}, ${handle.handlePoint.y})`"
            role="slider"
            :tabindex="handle.canDragOnCanvas ? 0 : -1"
            :aria-label="`Canvas ストップ ${handle.index + 1} の位置`"
            :aria-disabled="!handle.canDragOnCanvas ? 'true' : undefined"
            :aria-valuemin="0"
            :aria-valuemax="100"
            :aria-valuenow="Math.round(handle.relativePercent)"
            :aria-valuetext="formatStopPositionText(handle.position)"
            :data-selected="handle.isSelected ? 'true' : 'false'"
            :data-seam="handle.seamSide ?? 'none'"
            :data-clamped="handle.isClamped ? 'true' : 'false'"
            :data-collision="handle.hasCollision ? 'true' : 'false'"
            :data-can-drag="handle.canDragOnCanvas ? 'true' : 'false'"
            :data-testid="`canvas-stop-handle-${handle.id}`"
            @pointerdown="handleStopPointerDown(handle, $event)"
            @touchstart.prevent
            @contextmenu.prevent
            @keydown="handleStopKeyDown(handle, $event)"
          >
            <circle :r="layout.metrics.hitRadius" class="conic-guide__hit-target" />
            <rect x="-10" y="-10" width="20" height="20" rx="4" class="conic-guide__stop-frame" />
            <rect
              x="-7"
              y="-7"
              width="14"
              height="14"
              rx="2.5"
              :fill="colorStopColorMap.get(handle.id) ?? '#818cf8'"
              class="conic-guide__stop-swatch"
            />
            <circle
              v-if="handle.seamSide === 'start'"
              cx="0"
              cy="0"
              r="2.25"
              class="conic-guide__seam-dot-start"
              aria-hidden="true"
            />
            <rect
              v-else-if="handle.seamSide === 'end'"
              x="-2.25"
              y="-2.25"
              width="4.5"
              height="4.5"
              rx="1"
              class="conic-guide__seam-dot-end"
              aria-hidden="true"
            />
          </g>
        </g>

        <!-- Inner Start Angle handle (distinct directional circular rotation knob) -->
        <g
          class="conic-guide__angle-handle"
          :class="{ 'conic-guide__handle--disabled': !layout.startAngleHandle.canDragOnCanvas }"
          :transform="`translate(${layout.startAngleHandle.handlePoint.x}, ${layout.startAngleHandle.handlePoint.y})`"
          role="slider"
          :tabindex="layout.startAngleHandle.canDragOnCanvas ? 0 : -1"
          aria-label="Canvas 開始角度ハンドル"
          :aria-disabled="!layout.startAngleHandle.canDragOnCanvas ? 'true' : undefined"
          :aria-valuemin="0"
          :aria-valuemax="359"
          :aria-valuenow="Math.round(geometry.startAngleDegrees)"
          :aria-valuetext="startAngleAriaValueText"
          :data-clamped="layout.startAngleHandle.isClamped ? 'true' : 'false'"
          :data-collision="layout.startAngleHandle.hasCollision ? 'true' : 'false'"
          :data-can-drag="layout.startAngleHandle.canDragOnCanvas ? 'true' : 'false'"
          data-testid="canvas-conic-start-angle-handle"
          @pointerdown="handleStartAnglePointerDown"
          @touchstart.prevent
          @contextmenu.prevent
          @keydown="handleStartAngleKeyDown"
        >
          <circle :r="layout.metrics.hitRadius" class="conic-guide__hit-target" />
          <circle r="10.5" class="conic-guide__angle-knob" />
          <g :transform="`rotate(${geometry.startAngleDegrees})`">
            <path d="M 0 -5.5 L 3.8 2.5 L 0 0.5 L -3.8 2.5 Z" class="conic-guide__angle-arrow" />
          </g>
        </g>

        <!-- Center handle (distinct circular crosshair ⊕) -->
        <g
          class="conic-guide__center-handle"
          :class="{ 'conic-guide__handle--disabled': !layout.centerHandle.canDragOnCanvas }"
          :transform="`translate(${layout.centerHandle.point.x}, ${layout.centerHandle.point.y})`"
          role="slider"
          aria-roledescription="2D 中心位置ハンドル"
          :tabindex="layout.centerHandle.canDragOnCanvas ? 0 : -1"
          aria-label="Canvas 中心位置ハンドル"
          :aria-disabled="!layout.centerHandle.canDragOnCanvas ? 'true' : undefined"
          :aria-valuetext="centerAriaValueText"
          :data-collision="layout.centerHandle.hasCollision ? 'true' : 'false'"
          :data-can-drag="layout.centerHandle.canDragOnCanvas ? 'true' : 'false'"
          data-testid="canvas-conic-center-handle"
          @pointerdown="handleCenterPointerDown"
          @touchstart.prevent
          @contextmenu.prevent
          @keydown="handleCenterKeyDown"
        >
          <circle :r="layout.metrics.hitRadius" class="conic-guide__hit-target" />
          <circle r="10" class="conic-guide__center-ring" />
          <path d="M -5 0 L 5 0 M 0 -5 L 0 5" class="conic-guide__center-cross" />
          <circle r="2" class="conic-guide__center-dot" />
        </g>
      </template>
    </svg>

    <div
      v-if="statusMessages.length > 0"
      class="conic-guide__status"
      role="status"
      data-testid="canvas-conic-status"
    >
      <p v-for="(msg, i) in statusMessages" :key="i" class="conic-guide__status-line">
        {{ msg }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.conic-guide-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.conic-guide {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  touch-action: none;
  overflow: visible;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.conic-guide__ring-halo {
  fill: none;
  stroke: rgb(17 19 24 / 0.72);
  stroke-width: 3.5;
  pointer-events: none;
}

.conic-guide__ring {
  fill: none;
  stroke: rgb(232 234 240 / 0.85);
  stroke-width: 1.5;
  pointer-events: none;
}

.conic-guide__ring-ext {
  fill: none;
  stroke: rgb(232 234 240 / 0.36);
  stroke-width: 1.25;
  stroke-dasharray: 4 4;
  pointer-events: none;
}

.conic-guide__start-orbit {
  fill: none;
  stroke: rgb(129 140 248 / 0.42);
  stroke-width: 1.25;
  stroke-dasharray: 3 3;
  pointer-events: none;
}

.conic-guide__start-spoke {
  stroke: var(--color-accent);
  stroke-width: 1.75;
  stroke-linecap: round;
  pointer-events: none;
}

.conic-guide__seam-ray {
  stroke: rgb(232 234 240 / 0.45);
  stroke-width: 1.25;
  stroke-dasharray: 3 3;
  pointer-events: none;
}

.conic-guide__repeating-arc-halo {
  fill: none;
  stroke: rgb(17 19 24 / 0.78);
  stroke-width: 7;
  stroke-linecap: butt;
  pointer-events: none;
}

.conic-guide__repeating-arc {
  fill: none;
  stroke: var(--color-accent);
  stroke-width: 4;
  stroke-linecap: butt;
  pointer-events: none;
}

.conic-guide__repeating-full {
  fill: none;
  stroke: var(--color-accent);
  stroke-width: 2.5;
  stroke-dasharray: 6 4;
  opacity: 0.85;
  pointer-events: none;
}

.conic-guide__repeating-tick {
  stroke: var(--color-accent-hover);
  stroke-width: 2;
  stroke-linecap: round;
  pointer-events: none;
}

.conic-guide__hit-ring {
  fill: none;
  stroke: transparent;
  stroke-width: 24;
  pointer-events: stroke;
  cursor: copy;
  touch-action: none;
}

.conic-guide__hit-target {
  fill: transparent;
  pointer-events: all;
}

.conic-guide__stop-stem {
  stroke: rgb(232 234 240 / 0.75);
  stroke-width: 1.5;
  pointer-events: none;
}

.conic-guide__stop-stem--clamped {
  stroke-dasharray: 2 2;
  stroke: var(--color-warning);
}

.conic-guide__stop-stem--collision {
  stroke-dasharray: 2 2;
  stroke: var(--color-warning);
}

.conic-guide__stop-anchor {
  fill: var(--color-canvas);
  stroke: rgb(232 234 240 / 0.9);
  stroke-width: 1.5;
  pointer-events: none;
}

.conic-guide__stop-handle {
  pointer-events: all;
  cursor: grab;
  touch-action: none;
  outline: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.conic-guide__stop-handle:active {
  cursor: grabbing;
}

.conic-guide__stop-frame {
  fill: var(--color-canvas);
  stroke: var(--color-text);
  stroke-width: 2;
}

.conic-guide__stop-handle--selected .conic-guide__stop-frame,
.conic-guide__stop-handle:focus-visible .conic-guide__stop-frame {
  stroke: var(--color-accent);
  stroke-width: 2.5;
}

.conic-guide__stop-swatch {
  stroke: rgb(17 19 24 / 0.5);
  stroke-width: 1;
}

.conic-guide__seam-dot-start {
  fill: var(--color-canvas);
  stroke: var(--color-text);
  stroke-width: 1;
  pointer-events: none;
}

.conic-guide__seam-dot-end {
  fill: var(--color-text);
  stroke: var(--color-canvas);
  stroke-width: 1;
  pointer-events: none;
}

.conic-guide__angle-handle {
  pointer-events: all;
  cursor: grab;
  touch-action: none;
  outline: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.conic-guide__angle-handle:active {
  cursor: grabbing;
}

.conic-guide__angle-knob {
  fill: var(--color-surface);
  stroke: var(--color-accent);
  stroke-width: 2;
}

.conic-guide__angle-arrow {
  fill: var(--color-accent-hover);
  pointer-events: none;
}

.conic-guide__angle-handle:hover .conic-guide__angle-knob,
.conic-guide__angle-handle:focus-visible .conic-guide__angle-knob {
  stroke: var(--color-text);
  stroke-width: 2.5;
}

.conic-guide__center-handle {
  pointer-events: all;
  cursor: move;
  touch-action: none;
  outline: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.conic-guide__center-ring {
  fill: var(--color-surface);
  stroke: var(--color-text);
  stroke-width: 2;
}

.conic-guide__center-cross {
  stroke: var(--color-text);
  stroke-width: 1.5;
  stroke-linecap: round;
  pointer-events: none;
}

.conic-guide__center-dot {
  fill: var(--color-accent);
  pointer-events: none;
}

.conic-guide__center-handle:hover .conic-guide__center-ring,
.conic-guide__center-handle:focus-visible .conic-guide__center-ring {
  stroke: var(--color-accent);
  stroke-width: 2.5;
}

.conic-guide__handle--disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.conic-guide__status {
  position: absolute;
  top: var(--space-xs);
  left: 50%;
  transform: translateX(-50%);
  width: max-content;
  max-width: calc(100% - var(--space-md));
  padding: 4px var(--space-sm);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background-color: rgb(23 25 30 / 0.9);
  color: var(--color-text-subtle);
  font-size: 0.7rem;
  line-height: 1.35;
  text-align: center;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.conic-guide__status-line {
  margin: 0;
}
</style>
