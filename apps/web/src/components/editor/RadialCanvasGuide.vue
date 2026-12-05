<script setup lang="ts">
import {
  circleRadialRadiusSize,
  ellipseRadialRadiiSize,
  gradientPosition,
  isEllipseRadialRadiiSize,
  isRadialExtentSize,
  length,
  percentage,
  positionValue,
  type ColorStop,
  type GradientPosition,
  type LengthPercentage,
  type RadialGradient,
  type RadialShape,
  type RadialSize,
} from '@gradator/core';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { formatColorCss } from '../../lib/color-adapter.ts';
import {
  distancePointToSegment,
  snapPercent,
  type Point2D,
  type Rect2D,
} from '../../lib/linear-geometry.ts';
import {
  createPointerFallbackController,
  focusWithoutScroll,
  releaseCaptureSafely,
  setCaptureSafely,
} from '../../lib/pointer-capture.ts';
import {
  computeRadialGeometry,
  computeRadialHandleLayout,
  computeRadialRepeatingGuide,
  computeRelativeCenterDrag,
  computeRelativeRadiusDrag,
  computeRelativeStopDrag,
  convertExtentToCustomSize,
  projectPointToRadialStopPercent,
  RADIAL_MAX_SVG_ELLIPSE_RADIUS,
  roundTo2Decimals,
  snapRadialRadiusValue,
  type CenterDragOrigin,
  type RadialStopHandleLayout,
  type RadiusDragOrigin,
  type StopDragOrigin,
} from '../../lib/radial-geometry.ts';
import type { RepeatingPeriodInfo } from '../../lib/stop-helpers.ts';
import { createGestureId } from '../ui/gesture-id.ts';

interface RadialCanvasGuideProps {
  stageWidth: number;
  stageHeight: number;
  previewRect: Rect2D;
  gradient: RadialGradient;
  repeating: boolean;
  repeatingPeriod: RepeatingPeriodInfo | null;
  colorStops: readonly ColorStop[];
  selectedStopId: string | null;
  canRemoveStop: boolean;
  hasNonPercentStop: boolean;
}

const props = defineProps<RadialCanvasGuideProps>();

const emit = defineEmits<{
  'update:center': [position: GradientPosition, gestureId: number];
  'commit:center': [position: GradientPosition, gestureId: number];
  'cancel:center': [gestureId: number];
  'update:radius': [axis: 'x' | 'y', size: RadialSize, gestureId: number];
  'commit:radius': [axis: 'x' | 'y', size: RadialSize, gestureId: number];
  'cancel:radius': [axis: 'x' | 'y', gestureId: number];
  'select:stop': [stopId: string];
  'update:stopPosition': [stopId: string, percent: number, gestureId: number];
  'commit:stopPosition': [stopId: string, percent: number, gestureId: number];
  'cancel:stopPosition': [stopId: string, gestureId: number];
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

interface RadiusDragState {
  readonly kind: 'radius';
  readonly axis: 'x' | 'y';
  readonly pointerId: number;
  readonly gestureId: number;
  readonly captureEl: Element;
  readonly shape: RadialShape;
  readonly origin: RadiusDragOrigin;
  readonly untouchedEllipseOtherAxis: LengthPercentage | null;
  lastSize: RadialSize;
  hasLiveUpdate: boolean;
}

interface StopDragState {
  readonly kind: 'stop';
  readonly stopId: string;
  readonly pointerId: number;
  readonly gestureId: number;
  readonly captureEl: Element;
  readonly origin: StopDragOrigin;
  lastValue: number;
  hasLiveUpdate: boolean;
}

interface RayTapState {
  readonly kind: 'ray-tap';
  readonly pointerId: number;
  readonly captureEl: Element;
  readonly startX: number;
  readonly startY: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly rx: number;
  readonly hitStart: Point2D;
  readonly hitEnd: Point2D;
  moved: boolean;
}

type ActiveRadialInteraction = CenterDragState | RadiusDragState | StopDragState | RayTapState;

const RAY_TAP_THRESHOLD_PX = 4;
const RAY_HIT_STROKE_HALF_WIDTH = 10;

let nextClipId = 0;
const previewClipId = `radial-preview-clip-${++nextClipId}`;

const svgRef = ref<SVGSVGElement | null>(null);
const isCoarsePointer = ref(false);
let coarseMediaQuery: MediaQueryList | null = null;
let activeInteraction: ActiveRadialInteraction | null = null;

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
  computeRadialGeometry(props.gradient, props.previewRect, props.stageWidth, props.stageHeight),
);

const layout = computed(() => {
  const geom = geometry.value;
  if (!geom.calculable) {
    return null;
  }
  return computeRadialHandleLayout(
    geom,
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

const showEndingEllipse = computed(() => {
  const geom = geometry.value;
  return (
    geom.calculable &&
    !geom.isDegenerate &&
    !geom.isExtremeRadius &&
    Math.abs(geom.center.x) <= RADIAL_MAX_SVG_ELLIPSE_RADIUS &&
    Math.abs(geom.center.y) <= RADIAL_MAX_SVG_ELLIPSE_RADIUS
  );
});

const repeatingGuide = computed(() => {
  const geom = geometry.value;
  if (!props.repeating || !geom.calculable) {
    return null;
  }
  return computeRadialRepeatingGuide(
    geom,
    props.repeatingPeriod,
    props.stageWidth,
    props.stageHeight,
  );
});

const centerAriaValueText = computed(() => {
  const geom = geometry.value;
  if (!geom.calculable) {
    return '計算不可';
  }
  return `X ${geom.positionX.displayText}, Y ${geom.positionY.displayText}`;
});

const radiusXAriaLabel = computed(() => {
  const geom = geometry.value;
  return geom.effectiveShape === 'circle' ? 'Canvas 円の半径ハンドル' : 'Canvas X 半径ハンドル';
});

const radiusXAriaValueText = computed(() => {
  const geom = geometry.value;
  if (!geom.calculable) {
    return '計算不可';
  }
  if (isRadialExtentSize(geom.effectiveSize)) {
    return `${geom.effectiveSize.extent}（実効 ${Math.round(geom.rx)}px）`;
  }
  if (geom.effectiveSize.kind === 'length') {
    return `${roundTo2Decimals(geom.effectiveSize.radius.value)}${geom.effectiveSize.radius.unit}`;
  }
  return `${roundTo2Decimals(geom.effectiveSize.x.value)}${geom.effectiveSize.x.unit}`;
});

const radiusYAriaValueText = computed(() => {
  const geom = geometry.value;
  if (!geom.calculable) {
    return '計算不可';
  }
  if (isRadialExtentSize(geom.effectiveSize)) {
    return `${geom.effectiveSize.extent}（実効 ${Math.round(geom.ry)}px）`;
  }
  if (geom.effectiveSize.kind === 'radii') {
    return `${roundTo2Decimals(geom.effectiveSize.y.value)}${geom.effectiveSize.y.unit}`;
  }
  return `${Math.round(geom.ry)}px`;
});

const statusNotice = computed<string | null>(() => {
  const geom = geometry.value;
  if (!geom.calculable) {
    if (geom.reason === 'unsupported-unit') {
      const units = geom.unsupportedUnits.join(', ');
      return `相対単位（${units}）を含むため Canvas ガイドを制限中です。Inspector・CSS 出力で元の値を保持します。`;
    }
    return '現在の設定では Canvas ガイドを計算できません。Inspector から調整してください。';
  }
  if (geom.isCenterOutsideStage) {
    return '中心位置が表示範囲外のため一部ガイドを制限中です。Inspector から調整または中央へ戻せます。';
  }
  if (geom.isDegenerate) {
    return '半径が 0 のため Canvas 上の Stop 操作を制限中です。半径ハンドルまたは Inspector から回復できます。';
  }
  if (geom.isExtremeRadius) {
    return '半径が非常に大きいため外周ガイド描画を省略しています（ハンドル・Inspector・CSS は利用可能）。';
  }
  if (!geom.canDragCenter) {
    return '中心位置に % 以外の表現が含まれるため中心ドラッグを制限中です（Inspector から換算・編集できます）。';
  }
  if (!geom.canDragRadiusX || (geom.effectiveShape === 'ellipse' && !geom.canDragRadiusY)) {
    return '半径に編集対象外の単位が含まれるため該当ハンドルのドラッグを制限中です（Inspector で保持・換算できます）。';
  }
  if (layout.value?.hasPostClampOverlap) {
    return 'ステージ端付近のため一部ハンドルが近接しています。細かい調整は Inspector / Stop 一覧を利用できます。';
  }
  if (layout.value?.hasOverlappingStops) {
    return '重複 Stop は選択中を前面に表示します。別 Stop の選択・入替は Stop 一覧から行えます。';
  }
  if (props.hasNonPercentStop) {
    return '% 以外の単位を持つ Stop は Canvas 軸へ表示せず、Stop 一覧・CSS 出力で保持します。';
  }
  return null;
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

  if (current.kind === 'ray-tap') {
    return;
  }
  if (!current.hasLiveUpdate) {
    return;
  }

  if (mode === 'cancel') {
    if (current.kind === 'center') {
      emit('cancel:center', current.gestureId);
    } else if (current.kind === 'radius') {
      emit('cancel:radius', current.axis, current.gestureId);
    } else {
      emit('cancel:stopPosition', current.stopId, current.gestureId);
    }
    return;
  }

  if (current.kind === 'center') {
    emit('commit:center', current.lastPosition, current.gestureId);
  } else if (current.kind === 'radius') {
    emit('commit:radius', current.axis, current.lastSize, current.gestureId);
  } else {
    emit('commit:stopPosition', current.stopId, current.lastValue, current.gestureId);
  }
}

// Safely conclude an active drag if viewport/orientation/foldable resize changes geometry mid-gesture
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

function buildNextRadiusSize(state: RadiusDragState, nextValue: number): RadialSize {
  if (state.shape === 'circle') {
    return circleRadialRadiusSize(length(nextValue, 'px'));
  }
  const activeUnitValue: LengthPercentage =
    state.origin.targetUnit === 'px' ? length(nextValue, 'px') : percentage(nextValue);
  const otherAxis = state.untouchedEllipseOtherAxis ?? percentage(50);
  return state.axis === 'x'
    ? ellipseRadialRadiiSize(activeUnitValue, otherAxis)
    : ellipseRadialRadiiSize(otherAxis, activeUnitValue);
}

function handleCenterPointerDown(event: PointerEvent): void {
  if (event.button !== 0 && event.pointerType === 'mouse') {
    return;
  }
  event.stopPropagation();
  const geom = geometry.value;
  const currentLayout = layout.value;
  if (activeInteraction !== null || !geom.calculable || !geom.canDragCenter || !currentLayout) {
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
  if (!geom.calculable || !geom.canDragCenter) {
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

function handleRadiusPointerDown(axis: 'x' | 'y', event: PointerEvent): void {
  if (event.button !== 0 && event.pointerType === 'mouse') {
    return;
  }
  event.stopPropagation();
  const geom = geometry.value;
  if (activeInteraction !== null || !geom.calculable) {
    return;
  }
  const canDrag = axis === 'x' ? geom.canDragRadiusX : geom.canDragRadiusY;
  if (!canDrag) {
    return;
  }

  const shape = geom.effectiveShape;
  let targetUnit: '%' | 'px' = shape === 'circle' ? 'px' : '%';
  let untouchedEllipseOtherAxis: LengthPercentage | null = null;

  if (shape === 'ellipse') {
    if (isEllipseRadialRadiiSize(geom.effectiveSize)) {
      const activeAxisVal = axis === 'x' ? geom.effectiveSize.x : geom.effectiveSize.y;
      targetUnit = activeAxisVal.unit === 'px' ? 'px' : '%';
      untouchedEllipseOtherAxis = axis === 'x' ? geom.effectiveSize.y : geom.effectiveSize.x;
    } else {
      // Transitioning from Extent -> Custom for Ellipse: snapshot untouched axis in % with 2-decimal precision
      const converted = convertExtentToCustomSize(
        'ellipse',
        geom.rx,
        geom.ry,
        props.previewRect.width,
        props.previewRect.height,
      );
      if (converted === null || !isEllipseRadialRadiiSize(converted)) {
        return;
      }
      targetUnit = '%';
      untouchedEllipseOtherAxis = axis === 'x' ? converted.y : converted.x;
    }
  } else if (isRadialExtentSize(geom.effectiveSize)) {
    const converted = convertExtentToCustomSize(
      'circle',
      geom.rx,
      geom.ry,
      props.previewRect.width,
      props.previewRect.height,
    );
    if (converted === null) {
      return;
    }
  }

  event.preventDefault();

  const target = event.currentTarget as Element;
  const captureEl = svgRef.value ?? target;
  const captured = setCaptureSafely(captureEl, event.pointerId);
  focusWithoutScroll(target);

  const origin: RadiusDragOrigin = {
    startClientCoord: axis === 'x' ? event.clientX : event.clientY,
    startRadiusPx: axis === 'x' ? geom.rx : geom.ry,
    axisPreviewSize: axis === 'x' ? props.previewRect.width : props.previewRect.height,
    targetUnit,
  };

  // NOTE: Do NOT mutate model or convert Extent -> Custom on mere pointerdown!
  activeInteraction = {
    kind: 'radius',
    axis,
    pointerId: event.pointerId,
    gestureId: createGestureId(),
    captureEl,
    shape,
    origin,
    untouchedEllipseOtherAxis,
    lastSize: geom.effectiveSize,
    hasLiveUpdate: false,
  };

  if (!captured) {
    fallbackController.attach(event.pointerId);
  }
}

function handleRadiusKeyDown(axis: 'x' | 'y', event: KeyboardEvent): void {
  const geom = geometry.value;
  if (!geom.calculable) {
    return;
  }
  const canDrag = axis === 'x' ? geom.canDragRadiusX : geom.canDragRadiusY;
  if (!canDrag) {
    return;
  }

  let direction: -1 | 1 | 'home' | null = null;
  if (axis === 'x') {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      direction = 1; // Leftward expands X radius
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      direction = -1;
    } else if (event.key === 'Home') {
      direction = 'home';
    }
  } else {
    if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
      direction = 1; // Upward expands Y radius
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
      direction = -1;
    } else if (event.key === 'Home') {
      direction = 'home';
    }
  }

  if (direction === null) {
    return;
  }

  const shape = geom.effectiveShape;

  let nextSize: RadialSize;
  if (shape === 'circle') {
    const step = event.shiftKey ? 10 : 1;
    const basePx = geom.rx;
    const candidate = basePx + direction * step;
    if (direction !== 'home' && !Number.isFinite(candidate)) {
      return;
    }
    const nextPx = direction === 'home' ? 0 : snapRadialRadiusValue(Math.max(0, candidate), 1);
    nextSize = circleRadialRadiusSize(length(nextPx, 'px'));
  } else if (isEllipseRadialRadiiSize(geom.effectiveSize)) {
    const activeVal = axis === 'x' ? geom.effectiveSize.x : geom.effectiveSize.y;
    const isPx = activeVal.unit === 'px';
    const step = isPx ? (event.shiftKey ? 10 : 1) : event.shiftKey ? 5 : 1;
    const candidate = activeVal.value + direction * step;
    if (direction !== 'home' && !Number.isFinite(candidate)) {
      return;
    }
    const nextVal = direction === 'home' ? 0 : snapRadialRadiusValue(Math.max(0, candidate), 1);
    const updatedAxis: LengthPercentage = isPx ? length(nextVal, 'px') : percentage(nextVal);
    nextSize =
      axis === 'x'
        ? ellipseRadialRadiiSize(updatedAxis, geom.effectiveSize.y)
        : ellipseRadialRadiiSize(geom.effectiveSize.x, updatedAxis);
  } else {
    const step = event.shiftKey ? 5 : 1;
    const axisSizePx = axis === 'x' ? props.previewRect.width : props.previewRect.height;
    const currentPx = axis === 'x' ? geom.rx : geom.ry;
    const currentPct = axisSizePx > 0 ? (currentPx / axisSizePx) * 100 : Number.NaN;
    if (!Number.isFinite(currentPct)) {
      return;
    }
    const candidate = currentPct + direction * step;
    if (direction !== 'home' && !Number.isFinite(candidate)) {
      return;
    }
    const nextPct = direction === 'home' ? 0 : snapRadialRadiusValue(Math.max(0, candidate), 1);
    const converted = convertExtentToCustomSize(
      'ellipse',
      geom.rx,
      geom.ry,
      props.previewRect.width,
      props.previewRect.height,
      { axis, value: percentage(nextPct) },
    );
    if (converted === null) {
      return;
    }
    nextSize = converted;
  }

  event.preventDefault();
  const gestureId = createGestureId();
  emit('update:radius', axis, nextSize, gestureId);
  emit('commit:radius', axis, nextSize, gestureId);
}

function handleStopPointerDown(stop: RadialStopHandleLayout, event: PointerEvent): void {
  if (event.button !== 0 && event.pointerType === 'mouse') {
    return;
  }
  event.stopPropagation();
  const geom = geometry.value;
  if (activeInteraction !== null || !geom.calculable || !geom.canEditStopsOnCanvas) {
    return;
  }
  event.preventDefault();

  emit('select:stop', stop.id);

  const target = event.currentTarget as Element;
  // Capture on static SVG root so selecting or crossing stops never interrupts capture
  const captureEl = svgRef.value ?? target;
  const captured = setCaptureSafely(captureEl, event.pointerId);
  focusWithoutScroll(target);

  activeInteraction = {
    kind: 'stop',
    stopId: stop.id,
    pointerId: event.pointerId,
    gestureId: createGestureId(),
    captureEl,
    origin: {
      startClientX: event.clientX,
      startPercent: stop.percent,
      startRxPx: geom.rx,
    },
    lastValue: stop.percent,
    hasLiveUpdate: false,
  };

  if (!captured) {
    fallbackController.attach(event.pointerId);
  }
}

function handleStopKeyDown(stop: RadialStopHandleLayout, event: KeyboardEvent): void {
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

function handleRayPointerDown(event: PointerEvent): void {
  if (event.button !== 0 && event.pointerType === 'mouse') {
    return;
  }
  event.stopPropagation();
  const geom = geometry.value;
  const currentLayout = layout.value;
  if (
    activeInteraction !== null ||
    !geom.calculable ||
    !geom.canEditStopsOnCanvas ||
    !currentLayout?.stopHitLineStart ||
    !currentLayout.stopHitLineEnd
  ) {
    return;
  }

  const target = event.currentTarget as Element;
  const captureEl = svgRef.value ?? target;
  const captured = setCaptureSafely(captureEl, event.pointerId);

  activeInteraction = {
    kind: 'ray-tap',
    pointerId: event.pointerId,
    captureEl,
    startX: event.clientX,
    startY: event.clientY,
    centerX: geom.center.x,
    centerY: geom.center.y,
    rx: geom.rx,
    hitStart: currentLayout.stopHitLineStart,
    hitEnd: currentLayout.stopHitLineEnd,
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

  if (activeInteraction.kind === 'radius') {
    const clientCoord = activeInteraction.axis === 'x' ? event.clientX : event.clientY;
    if (
      !activeInteraction.hasLiveUpdate &&
      Math.abs(clientCoord - activeInteraction.origin.startClientCoord) === 0
    ) {
      return;
    }
    const nextValue = computeRelativeRadiusDrag(
      activeInteraction.origin,
      clientCoord,
      event.shiftKey,
    );
    if (!Number.isFinite(nextValue) || nextValue < 0) {
      return;
    }
    const nextSize = buildNextRadiusSize(activeInteraction, nextValue);
    activeInteraction.lastSize = nextSize;
    activeInteraction.hasLiveUpdate = true;
    emit('update:radius', activeInteraction.axis, nextSize, activeInteraction.gestureId);
    return;
  }

  if (activeInteraction.kind === 'stop') {
    const nextPercent = computeRelativeStopDrag(
      activeInteraction.origin,
      event.clientX,
      event.shiftKey,
    );
    if (!Number.isFinite(nextPercent)) {
      return;
    }
    activeInteraction.lastValue = nextPercent;
    activeInteraction.hasLiveUpdate = true;
    emit('update:stopPosition', activeInteraction.stopId, nextPercent, activeInteraction.gestureId);
    return;
  }

  // ray-tap
  const dist = Math.hypot(
    event.clientX - activeInteraction.startX,
    event.clientY - activeInteraction.startY,
  );
  if (dist > RAY_TAP_THRESHOLD_PX) {
    activeInteraction.moved = true;
  }
}

function processPointerUp(event: PointerEvent): void {
  if (activeInteraction === null || activeInteraction.pointerId !== event.pointerId) {
    return;
  }

  if (activeInteraction.kind === 'ray-tap') {
    const tap = activeInteraction;
    activeInteraction = null;
    fallbackController.clear();
    releaseCaptureSafely(tap.captureEl, tap.pointerId);

    const releaseDist = Math.hypot(event.clientX - tap.startX, event.clientY - tap.startY);
    if (tap.moved || releaseDist > RAY_TAP_THRESHOLD_PX) {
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
      distancePointToSegment(point, tap.hitStart, tap.hitEnd) > RAY_HIT_STROKE_HALF_WIDTH
    ) {
      return;
    }
    const projected = projectPointToRadialStopPercent(tap.centerX, tap.rx, point.x, {
      clamp: true,
    });
    const snapped = snapPercent(projected, event.shiftKey ? 5 : 1);
    emit('add:stopAt', snapped);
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
  <div class="radial-guide-layer">
    <svg
      ref="svgRef"
      class="radial-guide"
      :viewBox="`0 0 ${stageWidth} ${stageHeight}`"
      :width="stageWidth"
      :height="stageHeight"
      data-testid="radial-canvas-guide"
      aria-label="radial-gradient 編集ガイド"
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

      <template v-if="geometry.calculable && layout">
        <!-- Ending shape: dashed outside preview rectangle, solid halo + stroke inside -->
        <template v-if="showEndingEllipse">
          <ellipse
            :cx="geometry.center.x"
            :cy="geometry.center.y"
            :rx="geometry.rx"
            :ry="geometry.ry"
            class="radial-guide__shape-ext"
            data-testid="canvas-radial-ending-shape-ext"
          />
          <g :clip-path="`url(#${previewClipId})`">
            <ellipse
              :cx="geometry.center.x"
              :cy="geometry.center.y"
              :rx="geometry.rx"
              :ry="geometry.ry"
              class="radial-guide__shape-halo"
            />
            <ellipse
              :cx="geometry.center.x"
              :cy="geometry.center.y"
              :rx="geometry.rx"
              :ry="geometry.ry"
              class="radial-guide__shape"
              data-testid="canvas-radial-ending-shape"
            />
          </g>
        </template>

        <!-- Repeating cycle boundary ring (distinct from 100% ending shape) -->
        <ellipse
          v-if="repeatingGuide?.showRing"
          :cx="geometry.center.x"
          :cy="geometry.center.y"
          :rx="repeatingGuide.ringRx"
          :ry="repeatingGuide.ringRy"
          class="radial-guide__repeating-ring"
          data-testid="canvas-radial-repeating-ring"
        />

        <!-- Interactive controls when center is within stage -->
        <template v-if="!geometry.isCenterOutsideStage">
          <!-- Leftward X / Circle radius axis line -->
          <line
            :x1="geometry.center.x"
            :y1="geometry.center.y"
            :x2="layout.radiusXHandle.handlePoint.x"
            :y2="layout.radiusXHandle.handlePoint.y"
            :class="
              layout.radiusXHandle.hasMinStem || layout.radiusXHandle.isClamped
                ? 'radial-guide__axis-dashed'
                : 'radial-guide__axis-line'
            "
            data-testid="canvas-radial-axis-x"
          />

          <!-- Upward Y radius axis line (Ellipse only) -->
          <line
            v-if="layout.radiusYHandle"
            :x1="geometry.center.x"
            :y1="geometry.center.y"
            :x2="layout.radiusYHandle.handlePoint.x"
            :y2="layout.radiusYHandle.handlePoint.y"
            :class="
              layout.radiusYHandle.hasMinStem || layout.radiusYHandle.isClamped
                ? 'radial-guide__axis-dashed'
                : 'radial-guide__axis-line'
            "
            data-testid="canvas-radial-axis-y"
          />

          <!-- Rightward Stop ray (0% -> 100%) -->
          <template v-if="!geometry.isZeroRadiusX">
            <line
              :x1="layout.stopRayStart.x"
              :y1="layout.stopRayStart.y"
              :x2="layout.stopRayEnd.x"
              :y2="layout.stopRayEnd.y"
              class="radial-guide__ray-halo"
            />
            <line
              :x1="layout.stopRayStart.x"
              :y1="layout.stopRayStart.y"
              :x2="layout.stopRayEnd.x"
              :y2="layout.stopRayEnd.y"
              class="radial-guide__ray"
              data-testid="canvas-radial-stop-ray"
            />

            <!-- Repeating base-period highlight along rightward Stop ray -->
            <rect
              v-if="repeatingGuide"
              :x="repeatingGuide.startX"
              :y="repeatingGuide.y - 2"
              :width="Math.max(1, repeatingGuide.endX - repeatingGuide.startX)"
              height="4"
              rx="2"
              class="radial-guide__repeating-span"
              data-testid="canvas-repeating-period"
            />

            <!-- Transparent hit line for adding stops by tapping empty ray space -->
            <line
              v-if="layout.stopHitLineStart && layout.stopHitLineEnd"
              :x1="layout.stopHitLineStart.x"
              :y1="layout.stopHitLineStart.y"
              :x2="layout.stopHitLineEnd.x"
              :y2="layout.stopHitLineEnd.y"
              class="radial-guide__hit-line"
              data-testid="canvas-radial-stop-hit-line"
              @pointerdown="handleRayPointerDown"
              @contextmenu.prevent
            />
          </template>

          <!-- Suspended square colored Stop handles (disjoint from center handle) -->
          <g v-for="handle in layout.stopHandles" :key="handle.id" class="radial-guide__stop-group">
            <!-- Vertical pin stem from exact ray position to suspended handle -->
            <line
              :x1="handle.handlePoint.x"
              :y1="handle.rayPoint.y"
              :x2="handle.handlePoint.x"
              :y2="handle.handlePoint.y"
              class="radial-guide__stop-pin"
              :class="{ 'radial-guide__stop-pin--clamped': handle.isClamped }"
            />
            <circle
              v-if="!handle.isClamped"
              :cx="handle.rayPoint.x"
              :cy="handle.rayPoint.y"
              r="3"
              class="radial-guide__stop-anchor"
              aria-hidden="true"
            />
            <g
              class="radial-guide__stop-handle"
              :class="{ 'radial-guide__stop-handle--selected': handle.isSelected }"
              :transform="`translate(${handle.handlePoint.x}, ${handle.handlePoint.y})`"
              role="slider"
              tabindex="0"
              :aria-label="`Canvas ストップ ${handle.index + 1} の位置`"
              :aria-valuemin="0"
              :aria-valuemax="100"
              :aria-valuenow="Math.round(handle.percent)"
              :aria-valuetext="`${Math.round(handle.percent)}%`"
              :data-selected="handle.isSelected ? 'true' : 'false'"
              :data-pin-direction="layout.stopPinDirection"
              :data-clamped="handle.isClamped ? 'true' : 'false'"
              :data-testid="`canvas-stop-handle-${handle.id}`"
              @pointerdown="handleStopPointerDown(handle, $event)"
              @touchstart.prevent
              @contextmenu.prevent
              @keydown="handleStopKeyDown(handle, $event)"
            >
              <circle :r="layout.metrics.hitRadius" class="radial-guide__hit-target" />
              <rect
                x="-10"
                y="-10"
                width="20"
                height="20"
                rx="4"
                class="radial-guide__stop-frame"
              />
              <rect
                x="-7"
                y="-7"
                width="14"
                height="14"
                rx="2.5"
                :fill="colorStopColorMap.get(handle.id) ?? '#818cf8'"
                class="radial-guide__stop-swatch"
              />
              <!-- Out-of-stage chevron indicator -->
              <path
                v-if="handle.clampDirection === 'right'"
                d="M 12 -4 L 16 0 L 12 4"
                class="radial-guide__clamp-chevron"
              />
              <path
                v-else-if="handle.clampDirection === 'left'"
                d="M -12 -4 L -16 0 L -12 4"
                class="radial-guide__clamp-chevron"
              />
            </g>
          </g>

          <!-- X / Circle Radius handle (distinct horizontal diamond + arrows) -->
          <g
            class="radial-guide__radius-handle"
            :class="{ 'radial-guide__handle--disabled': !geometry.canDragRadiusX }"
            :transform="`translate(${layout.radiusXHandle.handlePoint.x}, ${layout.radiusXHandle.handlePoint.y})`"
            role="slider"
            :tabindex="geometry.canDragRadiusX ? 0 : -1"
            :aria-label="radiusXAriaLabel"
            :aria-disabled="!geometry.canDragRadiusX"
            :aria-valuemin="0"
            :aria-valuenow="Math.round(geometry.rx)"
            :aria-valuetext="radiusXAriaValueText"
            :data-clamped="layout.radiusXHandle.isClamped ? 'true' : 'false'"
            :data-min-stem="layout.radiusXHandle.hasMinStem ? 'true' : 'false'"
            data-testid="canvas-radial-radius-x-handle"
            @pointerdown="handleRadiusPointerDown('x', $event)"
            @touchstart.prevent
            @contextmenu.prevent
            @keydown="handleRadiusKeyDown('x', $event)"
          >
            <circle :r="layout.metrics.hitRadius" class="radial-guide__hit-target" />
            <polygon points="0,-11 11,0 0,11 -11,0" class="radial-guide__radius-knob" />
            <path
              d="M -5 0 L 5 0 M -3 -2.5 L -5.5 0 L -3 2.5 M 3 -2.5 L 5.5 0 L 3 2.5"
              class="radial-guide__radius-glyph"
            />
            <path
              v-if="layout.radiusXHandle.clampDirection === 'left'"
              d="M -13 -4 L -17 0 L -13 4"
              class="radial-guide__clamp-chevron"
            />
          </g>

          <!-- Y Radius handle (Ellipse only, distinct vertical diamond + arrows) -->
          <g
            v-if="layout.radiusYHandle"
            class="radial-guide__radius-handle"
            :class="{ 'radial-guide__handle--disabled': !geometry.canDragRadiusY }"
            :transform="`translate(${layout.radiusYHandle.handlePoint.x}, ${layout.radiusYHandle.handlePoint.y})`"
            role="slider"
            :tabindex="geometry.canDragRadiusY ? 0 : -1"
            aria-label="Canvas Y 半径ハンドル"
            :aria-disabled="!geometry.canDragRadiusY"
            :aria-valuemin="0"
            :aria-valuenow="Math.round(geometry.ry)"
            :aria-valuetext="radiusYAriaValueText"
            :data-clamped="layout.radiusYHandle.isClamped ? 'true' : 'false'"
            :data-min-stem="layout.radiusYHandle.hasMinStem ? 'true' : 'false'"
            data-testid="canvas-radial-radius-y-handle"
            @pointerdown="handleRadiusPointerDown('y', $event)"
            @touchstart.prevent
            @contextmenu.prevent
            @keydown="handleRadiusKeyDown('y', $event)"
          >
            <circle :r="layout.metrics.hitRadius" class="radial-guide__hit-target" />
            <polygon points="0,-11 11,0 0,11 -11,0" class="radial-guide__radius-knob" />
            <path
              d="M 0 -5 L 0 5 M -2.5 -3 L 0 -5.5 L 2.5 -3 M -2.5 3 L 0 5.5 L 2.5 3"
              class="radial-guide__radius-glyph"
            />
            <path
              v-if="layout.radiusYHandle.clampDirection === 'up'"
              d="M -4 -13 L 0 -17 L 4 -13"
              class="radial-guide__clamp-chevron"
            />
          </g>

          <!-- Center handle (distinct circular crosshair ⊕) -->
          <g
            class="radial-guide__center-handle"
            :class="{ 'radial-guide__handle--disabled': !geometry.canDragCenter }"
            :transform="`translate(${layout.centerHandle.point.x}, ${layout.centerHandle.point.y})`"
            role="slider"
            aria-roledescription="2D 中心位置ハンドル"
            :tabindex="geometry.canDragCenter ? 0 : -1"
            aria-label="Canvas 中心位置ハンドル"
            :aria-disabled="!geometry.canDragCenter"
            :aria-valuetext="centerAriaValueText"
            data-testid="canvas-radial-center-handle"
            @pointerdown="handleCenterPointerDown"
            @touchstart.prevent
            @contextmenu.prevent
            @keydown="handleCenterKeyDown"
          >
            <circle :r="layout.metrics.hitRadius" class="radial-guide__hit-target" />
            <circle r="10" class="radial-guide__center-ring" />
            <path d="M -5 0 L 5 0 M 0 -5 L 0 5" class="radial-guide__center-cross" />
            <circle r="2" class="radial-guide__center-dot" />
          </g>
        </template>
      </template>
    </svg>

    <div
      v-if="statusNotice"
      class="radial-guide__status"
      role="status"
      data-testid="canvas-radial-status"
    >
      {{ statusNotice }}
    </div>
  </div>
</template>

<style scoped>
.radial-guide-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.radial-guide {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  /* Setting touch-action: none on the SVG root ensures hits on interactive SVG
     children prevent browser scroll takeover while pointer-events: none lets
     empty Canvas regions scroll the page normally. */
  touch-action: none;
  overflow: visible;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.radial-guide__shape-halo {
  fill: none;
  stroke: rgb(17 19 24 / 0.72);
  stroke-width: 3.5;
  pointer-events: none;
}

.radial-guide__shape {
  fill: none;
  stroke: rgb(232 234 240 / 0.85);
  stroke-width: 1.5;
  pointer-events: none;
}

.radial-guide__shape-ext {
  fill: none;
  stroke: rgb(232 234 240 / 0.36);
  stroke-width: 1.25;
  stroke-dasharray: 4 4;
  pointer-events: none;
}

.radial-guide__repeating-ring {
  fill: none;
  stroke: var(--color-accent);
  stroke-width: 1.75;
  stroke-dasharray: 5 3;
  opacity: 0.9;
  pointer-events: none;
}

.radial-guide__axis-line {
  stroke: rgb(232 234 240 / 0.7);
  stroke-width: 1.5;
  stroke-linecap: round;
  pointer-events: none;
}

.radial-guide__axis-dashed {
  stroke: rgb(232 234 240 / 0.55);
  stroke-width: 1.5;
  stroke-dasharray: 3 3;
  stroke-linecap: round;
  pointer-events: none;
}

.radial-guide__ray-halo {
  stroke: rgb(17 19 24 / 0.72);
  stroke-width: 4;
  stroke-linecap: round;
  pointer-events: none;
}

.radial-guide__ray {
  stroke: rgb(232 234 240 / 0.92);
  stroke-width: 1.75;
  stroke-linecap: round;
  pointer-events: none;
}

.radial-guide__repeating-span {
  fill: var(--color-accent);
  opacity: 0.9;
  pointer-events: none;
}

.radial-guide__hit-line {
  stroke: transparent;
  stroke-width: 20;
  pointer-events: stroke;
  cursor: copy;
  touch-action: none;
}

.radial-guide__hit-target {
  fill: transparent;
  pointer-events: all;
}

.radial-guide__stop-pin {
  stroke: rgb(232 234 240 / 0.75);
  stroke-width: 1.5;
  pointer-events: none;
}

.radial-guide__stop-pin--clamped {
  stroke-dasharray: 2 2;
  stroke: var(--color-warning);
}

.radial-guide__stop-anchor {
  fill: var(--color-canvas);
  stroke: rgb(232 234 240 / 0.9);
  stroke-width: 1.5;
  pointer-events: none;
}

.radial-guide__stop-handle {
  pointer-events: all;
  cursor: grab;
  touch-action: none;
  outline: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.radial-guide__stop-handle:active {
  cursor: grabbing;
}

.radial-guide__stop-frame {
  fill: var(--color-canvas);
  stroke: var(--color-text);
  stroke-width: 2;
}

.radial-guide__stop-handle--selected .radial-guide__stop-frame,
.radial-guide__stop-handle:focus-visible .radial-guide__stop-frame {
  stroke: var(--color-accent);
  stroke-width: 2.5;
}

.radial-guide__stop-swatch {
  stroke: rgb(17 19 24 / 0.5);
  stroke-width: 1;
}

.radial-guide__radius-handle {
  pointer-events: all;
  cursor: grab;
  touch-action: none;
  outline: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.radial-guide__radius-handle:active {
  cursor: grabbing;
}

.radial-guide__radius-knob {
  fill: var(--color-surface);
  stroke: var(--color-text);
  stroke-width: 2;
}

.radial-guide__radius-glyph {
  fill: none;
  stroke: var(--color-accent);
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}

.radial-guide__radius-handle:hover .radial-guide__radius-knob,
.radial-guide__radius-handle:focus-visible .radial-guide__radius-knob {
  stroke: var(--color-accent);
  stroke-width: 2.5;
}

.radial-guide__center-handle {
  pointer-events: all;
  cursor: move;
  touch-action: none;
  outline: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.radial-guide__center-ring {
  fill: var(--color-surface);
  stroke: var(--color-text);
  stroke-width: 2;
}

.radial-guide__center-cross {
  stroke: var(--color-text);
  stroke-width: 1.5;
  stroke-linecap: round;
  pointer-events: none;
}

.radial-guide__center-dot {
  fill: var(--color-accent);
  pointer-events: none;
}

.radial-guide__center-handle:hover .radial-guide__center-ring,
.radial-guide__center-handle:focus-visible .radial-guide__center-ring {
  stroke: var(--color-accent);
  stroke-width: 2.5;
}

.radial-guide__handle--disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.radial-guide__clamp-chevron {
  fill: none;
  stroke: var(--color-warning);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}

.radial-guide__status {
  position: absolute;
  top: var(--space-xs);
  left: 50%;
  transform: translateX(-50%);
  width: max-content;
  max-width: calc(100% - var(--space-md));
  padding: 4px var(--space-sm);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background-color: rgb(23 25 30 / 0.88);
  color: var(--color-text-subtle);
  font-size: 0.7rem;
  line-height: 1.35;
  text-align: center;
  pointer-events: none;
}
</style>
