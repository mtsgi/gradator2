import {
  circleRadialRadiusSize,
  ellipseRadialRadiiSize,
  isLengthUnit,
  length,
  percentage,
  radialExtentSize,
  type ColorStop,
  type GradientPosition,
  type HorizontalPosition,
  type Length,
  type LengthPercentage,
  type RadialGradient,
  type RadialShape,
  type RadialSize,
  type VerticalPosition,
} from '@gradator/core';
import { clampChannel, normalizeZero } from './color-adapter.ts';
import {
  CANVAS_HANDLE_HIT_RADIUS,
  snapPercent,
  type Point2D,
  type Rect2D,
} from './linear-geometry.ts';
import { getStopPercent } from './stop-helpers.ts';

/**
 * Fine-pointer (desktop) Canvas handle metrics:
 * - `hitRadius = 18px` (diameter `36px`, matching LinearCanvasGuide)
 * - `stopPinOffset = 38px > 36px` guarantees 0% stop pin never overlaps center
 * - `minRadiusStem = 40px > 36px` guarantees radius handles never overlap center even at rx/ry = 0
 */
export const RADIAL_FINE_HANDLE_HIT_RADIUS = CANVAS_HANDLE_HIT_RADIUS;
export const RADIAL_FINE_STOP_PIN_OFFSET = 38;
export const RADIAL_FINE_MIN_RADIUS_STEM = 40;
export const RADIAL_FINE_STAGE_PADDING = 20;

/**
 * Coarse-pointer (touch/mobile) Canvas handle metrics:
 * - `hitRadius = 22px` (diameter `44px`, satisfying 44px touch target minimum)
 * - `stopPinOffset = 46px > 44px` and `minRadiusStem = 48px > 44px` preserve strict disjointness
 */
export const RADIAL_COARSE_HANDLE_HIT_RADIUS = 22;
export const RADIAL_COARSE_STOP_PIN_OFFSET = 46;
export const RADIAL_COARSE_MIN_RADIUS_STEM = 48;
export const RADIAL_COARSE_STAGE_PADDING = 24;

/**
 * Upper threshold for rendering the ending-shape `<ellipse>` SVG path.
 * Radii larger than this remain valid in CSS output and handles, while omitting
 * giant SVG rasterization paths that could stall or break browser rendering.
 */
export const RADIAL_MAX_SVG_ELLIPSE_RADIUS = 10_000;

/**
 * Exact CSS Values Level 4 absolute length conversion factors to CSS pixels
 * (1in = 96px = 2.54cm = 25.4mm = 72pt = 6pc). Relative length units
 * (`em`, `rem`, `vw`, `vh`, `vmin`, `vmax`) are deliberately excluded so no
 * guessed conversion is ever performed.
 */
const CSS_ABSOLUTE_LENGTH_PX_SCALE: Readonly<Record<string, number>> = {
  px: 1,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  pt: 96 / 72,
  pc: 16,
};

export interface RadialHandleMetrics {
  readonly hitRadius: number;
  readonly stopPinOffset: number;
  readonly minRadiusStem: number;
  readonly stagePadding: number;
}

export function getRadialHandleMetrics(coarsePointer: boolean): RadialHandleMetrics {
  if (coarsePointer) {
    return {
      hitRadius: RADIAL_COARSE_HANDLE_HIT_RADIUS,
      stopPinOffset: RADIAL_COARSE_STOP_PIN_OFFSET,
      minRadiusStem: RADIAL_COARSE_MIN_RADIUS_STEM,
      stagePadding: RADIAL_COARSE_STAGE_PADDING,
    };
  }
  return {
    hitRadius: RADIAL_FINE_HANDLE_HIT_RADIUS,
    stopPinOffset: RADIAL_FINE_STOP_PIN_OFFSET,
    minRadiusStem: RADIAL_FINE_MIN_RADIUS_STEM,
    stagePadding: RADIAL_FINE_STAGE_PADDING,
  };
}

export function roundTo2Decimals(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return normalizeZero(Math.round(value * 100) / 100);
}

export function isAbsoluteLengthUnit(unit: string): boolean {
  return Object.hasOwn(CSS_ABSOLUTE_LENGTH_PX_SCALE, unit);
}

/**
 * Converts a CSS absolute `<length>` to CSS pixels exactly.
 * Returns `null` for relative units (`em`, `rem`, `vw`, `vh`, `vmin`, `vmax`)
 * or non-finite values so callers never substitute guessed pixel values.
 */
export function resolveLengthToCssPx(value: Length): number | null {
  if (!Number.isFinite(value.value)) {
    return null;
  }
  const scale = CSS_ABSOLUTE_LENGTH_PX_SCALE[value.unit];
  if (scale === undefined) {
    return null;
  }
  return normalizeZero(value.value * scale);
}

/**
 * Converts a `<length-percentage>` to CSS pixels against `referencePx`.
 * Returns `null` when the unit is relative/unresolvable or inputs are invalid.
 */
export function resolveLengthPercentageToCssPx(
  value: LengthPercentage,
  referencePx: number,
): number | null {
  if (!Number.isFinite(value.value)) {
    return null;
  }
  if (value.unit === '%') {
    if (!Number.isFinite(referencePx) || referencePx <= 0) {
      return null;
    }
    return normalizeZero((value.value / 100) * referencePx);
  }
  return resolveLengthToCssPx(value);
}

/**
 * Resolves the effective CSS Images shape when `shape` is omitted:
 * single `<length>` implies `circle`, otherwise `ellipse`.
 */
export function resolveEffectiveRadialShape(gradient: RadialGradient): RadialShape {
  if (gradient.shape !== undefined) {
    return gradient.shape;
  }
  return gradient.size?.kind === 'length' ? 'circle' : 'ellipse';
}

/**
 * Resolves the effective CSS Images size when `size` is omitted (`farthest-corner`).
 */
export function resolveEffectiveRadialSize(gradient: RadialGradient): RadialSize {
  return gradient.size ?? radialExtentSize('farthest-corner');
}

export function formatLengthPercentageDisplay(value: LengthPercentage): string {
  const formatted = Number.isFinite(value.value)
    ? String(roundTo2Decimals(value.value))
    : String(value.value);
  return `${formatted}${value.unit}`;
}

export function formatPositionAxisDisplay(
  axis: HorizontalPosition | VerticalPosition | undefined,
): string {
  if (axis === undefined) {
    return '50%';
  }
  if (axis.kind === 'value') {
    return formatLengthPercentageDisplay(axis.value);
  }
  if (axis.kind === 'keyword') {
    return axis.keyword;
  }
  return `${axis.edge} ${formatLengthPercentageDisplay(axis.offset)}`;
}

export interface ResolvedPositionAxis {
  readonly isOmitted: boolean;
  readonly isExplicitPercent: boolean;
  /** True when Inspector/Canvas can edit this axis directly as `%` without unit conversion */
  readonly canEditPercentDirectly: boolean;
  /** Exact local coordinate in CSS px relative to preview box top-left, or `null` if relative unit */
  readonly localPx: number | null;
  /** Exact percentage relative to `boxSize` when mathematically convertible without guessing, else `null` */
  readonly exactPercent: number | null;
  readonly canExactConvertToPercent: boolean;
  readonly unsupportedUnit: string | null;
  readonly displayText: string;
}

export function resolveRadialPositionAxis(
  axis: HorizontalPosition | VerticalPosition | undefined,
  boxSize: number,
  orientation: 'x' | 'y',
): ResolvedPositionAxis {
  const hasValidBox = Number.isFinite(boxSize) && boxSize > 0;
  const displayText = formatPositionAxisDisplay(axis);

  if (axis === undefined) {
    return {
      isOmitted: true,
      isExplicitPercent: false,
      canEditPercentDirectly: true,
      localPx: hasValidBox ? normalizeZero(boxSize * 0.5) : null,
      exactPercent: 50,
      canExactConvertToPercent: true,
      unsupportedUnit: null,
      displayText,
    };
  }

  if (axis.kind === 'keyword') {
    let pct: number;
    if (orientation === 'x') {
      pct = axis.keyword === 'left' ? 0 : axis.keyword === 'right' ? 100 : 50;
    } else {
      pct = axis.keyword === 'top' ? 0 : axis.keyword === 'bottom' ? 100 : 50;
    }
    return {
      isOmitted: false,
      isExplicitPercent: false,
      canEditPercentDirectly: false,
      localPx: hasValidBox ? normalizeZero((pct / 100) * boxSize) : null,
      exactPercent: pct,
      canExactConvertToPercent: true,
      unsupportedUnit: null,
      displayText,
    };
  }

  if (axis.kind === 'value') {
    if (!Number.isFinite(axis.value.value)) {
      return {
        isOmitted: false,
        isExplicitPercent: false,
        canEditPercentDirectly: false,
        localPx: null,
        exactPercent: null,
        canExactConvertToPercent: false,
        unsupportedUnit: null,
        displayText,
      };
    }

    if (axis.value.unit === '%') {
      const pct = normalizeZero(axis.value.value);
      return {
        isOmitted: false,
        isExplicitPercent: true,
        canEditPercentDirectly: true,
        localPx: hasValidBox ? normalizeZero((pct / 100) * boxSize) : null,
        exactPercent: pct,
        canExactConvertToPercent: true,
        unsupportedUnit: null,
        displayText,
      };
    }

    const px = resolveLengthToCssPx(axis.value);
    if (px === null) {
      return {
        isOmitted: false,
        isExplicitPercent: false,
        canEditPercentDirectly: false,
        localPx: null,
        exactPercent: null,
        canExactConvertToPercent: false,
        unsupportedUnit: axis.value.unit,
        displayText,
      };
    }

    const exactPercent = hasValidBox ? roundTo2Decimals((px / boxSize) * 100) : null;
    return {
      isOmitted: false,
      isExplicitPercent: false,
      canEditPercentDirectly: false,
      localPx: px,
      exactPercent,
      canExactConvertToPercent: exactPercent !== null,
      unsupportedUnit: null,
      displayText,
    };
  }

  // edge-offset
  const offset = axis.offset;
  if (!Number.isFinite(offset.value)) {
    return {
      isOmitted: false,
      isExplicitPercent: false,
      canEditPercentDirectly: false,
      localPx: null,
      exactPercent: null,
      canExactConvertToPercent: false,
      unsupportedUnit: null,
      displayText,
    };
  }

  const isTrailingEdge = axis.edge === 'right' || axis.edge === 'bottom';
  if (offset.unit === '%') {
    const exactPercent = normalizeZero(isTrailingEdge ? 100 - offset.value : offset.value);
    return {
      isOmitted: false,
      isExplicitPercent: false,
      canEditPercentDirectly: false,
      localPx: hasValidBox ? normalizeZero((exactPercent / 100) * boxSize) : null,
      exactPercent,
      canExactConvertToPercent: true,
      unsupportedUnit: null,
      displayText,
    };
  }

  const offsetPx = resolveLengthToCssPx(offset);
  if (offsetPx === null) {
    return {
      isOmitted: false,
      isExplicitPercent: false,
      canEditPercentDirectly: false,
      localPx: null,
      exactPercent: null,
      canExactConvertToPercent: false,
      unsupportedUnit: offset.unit,
      displayText,
    };
  }

  if (!hasValidBox) {
    return {
      isOmitted: false,
      isExplicitPercent: false,
      canEditPercentDirectly: false,
      localPx: null,
      exactPercent: null,
      canExactConvertToPercent: false,
      unsupportedUnit: null,
      displayText,
    };
  }

  const localPx = normalizeZero(isTrailingEdge ? boxSize - offsetPx : offsetPx);
  return {
    isOmitted: false,
    isExplicitPercent: false,
    canEditPercentDirectly: false,
    localPx,
    exactPercent: roundTo2Decimals((localPx / boxSize) * 100),
    canExactConvertToPercent: true,
    unsupportedUnit: null,
    displayText,
  };
}

export type RadialGeometryFailureReason =
  | 'invalid-box'
  | 'non-finite'
  | 'negative-radius'
  | 'incompatible-size'
  | 'unsupported-unit';

export interface UnresolvedRadialGeometry {
  readonly calculable: false;
  readonly reason: RadialGeometryFailureReason;
  readonly effectiveShape: RadialShape;
  readonly effectiveSize: RadialSize;
  readonly unsupportedUnits: readonly string[];
}

export interface ResolvedRadialGeometry {
  readonly calculable: true;
  readonly effectiveShape: RadialShape;
  readonly effectiveSize: RadialSize;
  readonly positionX: ResolvedPositionAxis;
  readonly positionY: ResolvedPositionAxis;
  /** Center coordinate in stage coordinate space */
  readonly center: Point2D;
  /** Center coordinate relative to preview box top-left */
  readonly localCenter: Point2D;
  /** Effective horizontal radius in CSS px (`>= 0`) */
  readonly rx: number;
  /** Effective vertical radius in CSS px (`>= 0`) */
  readonly ry: number;
  readonly isZeroRadiusX: boolean;
  readonly isZeroRadiusY: boolean;
  readonly isDegenerate: boolean;
  readonly isExtremeRadius: boolean;
  readonly isCenterOutsidePreview: boolean;
  readonly isCenterOutsideStage: boolean;
  readonly canDragCenter: boolean;
  readonly canDragRadiusX: boolean;
  readonly canDragRadiusY: boolean;
  readonly canEditStopsOnCanvas: boolean;
}

export type RadialGeometryResult = ResolvedRadialGeometry | UnresolvedRadialGeometry;

/**
 * Computes the CSS Images Level 3 / 4 radial-gradient ending shape geometry
 * (`center`, `rx`, `ry`) for `gradient` against the real CSS preview box
 * `boxRect` inside a `(stageWidth, stageHeight)` stage.
 *
 * Pure and non-mutating: omitted properties are resolved to effective CSS
 * values without rewriting the model, and unresolvable relative units or
 * invalid values return `calculable: false` with a structured reason.
 */
export function computeRadialGeometry(
  gradient: RadialGradient,
  boxRect: Rect2D,
  stageWidth: number,
  stageHeight: number,
): RadialGeometryResult {
  const effectiveShape = resolveEffectiveRadialShape(gradient);
  const effectiveSize = resolveEffectiveRadialSize(gradient);

  if (
    !Number.isFinite(boxRect.x) ||
    !Number.isFinite(boxRect.y) ||
    !Number.isFinite(boxRect.width) ||
    !Number.isFinite(boxRect.height) ||
    boxRect.width <= 0 ||
    boxRect.height <= 0 ||
    !Number.isFinite(stageWidth) ||
    !Number.isFinite(stageHeight) ||
    stageWidth <= 0 ||
    stageHeight <= 0
  ) {
    return {
      calculable: false,
      reason: 'invalid-box',
      effectiveShape,
      effectiveSize,
      unsupportedUnits: [],
    };
  }

  const positionX = resolveRadialPositionAxis(gradient.position?.x, boxRect.width, 'x');
  const positionY = resolveRadialPositionAxis(gradient.position?.y, boxRect.height, 'y');

  const positionUnsupportedUnits = [positionX.unsupportedUnit, positionY.unsupportedUnit].filter(
    (unit): unit is string => unit !== null,
  );
  if (positionX.localPx === null || positionY.localPx === null) {
    return {
      calculable: false,
      reason: positionUnsupportedUnits.length > 0 ? 'unsupported-unit' : 'non-finite',
      effectiveShape,
      effectiveSize,
      unsupportedUnits: [...new Set(positionUnsupportedUnits)],
    };
  }

  const localCenter: Point2D = {
    x: positionX.localPx,
    y: positionY.localPx,
  };
  const center: Point2D = {
    x: normalizeZero(boxRect.x + localCenter.x),
    y: normalizeZero(boxRect.y + localCenter.y),
  };

  if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) {
    return {
      calculable: false,
      reason: 'non-finite',
      effectiveShape,
      effectiveSize,
      unsupportedUnits: [],
    };
  }

  let rx: number;
  let ry: number;

  if (effectiveSize.kind === 'extent') {
    const dxMin = Math.min(Math.abs(localCenter.x), Math.abs(boxRect.width - localCenter.x));
    const dxMax = Math.max(Math.abs(localCenter.x), Math.abs(boxRect.width - localCenter.x));
    const dyMin = Math.min(Math.abs(localCenter.y), Math.abs(boxRect.height - localCenter.y));
    const dyMax = Math.max(Math.abs(localCenter.y), Math.abs(boxRect.height - localCenter.y));

    if (effectiveShape === 'circle') {
      let radius: number;
      switch (effectiveSize.extent) {
        case 'closest-side':
          radius = Math.min(dxMin, dyMin);
          break;
        case 'farthest-side':
          radius = Math.max(dxMax, dyMax);
          break;
        case 'closest-corner':
          radius = Math.hypot(dxMin, dyMin);
          break;
        case 'farthest-corner':
          radius = Math.hypot(dxMax, dyMax);
          break;
      }
      rx = normalizeZero(radius);
      ry = normalizeZero(radius);
    } else {
      switch (effectiveSize.extent) {
        case 'closest-side':
          rx = normalizeZero(dxMin);
          ry = normalizeZero(dyMin);
          break;
        case 'farthest-side':
          rx = normalizeZero(dxMax);
          ry = normalizeZero(dyMax);
          break;
        case 'closest-corner':
          // CSS Images 3 §3.2.2: same aspect ratio as closest-side (dxMin : dyMin),
          // scaled so ellipse meets the closest corner (±dxMin, ±dyMin) -> factor sqrt(2).
          rx = normalizeZero(dxMin * Math.SQRT2);
          ry = normalizeZero(dyMin * Math.SQRT2);
          break;
        case 'farthest-corner':
          // CSS Images 3 §3.2.2: same aspect ratio as farthest-side (dxMax : dyMax),
          // scaled so ellipse meets the farthest corner (±dxMax, ±dyMax) -> factor sqrt(2).
          rx = normalizeZero(dxMax * Math.SQRT2);
          ry = normalizeZero(dyMax * Math.SQRT2);
          break;
      }
    }
  } else if (effectiveSize.kind === 'length') {
    if (effectiveShape === 'ellipse') {
      return {
        calculable: false,
        reason: 'incompatible-size',
        effectiveShape,
        effectiveSize,
        unsupportedUnits: [],
      };
    }
    if (!Number.isFinite(effectiveSize.radius.value)) {
      return {
        calculable: false,
        reason: 'non-finite',
        effectiveShape,
        effectiveSize,
        unsupportedUnits: [],
      };
    }
    if (effectiveSize.radius.value < 0) {
      return {
        calculable: false,
        reason: 'negative-radius',
        effectiveShape,
        effectiveSize,
        unsupportedUnits: [],
      };
    }
    const radiusPx = resolveLengthToCssPx(effectiveSize.radius);
    if (radiusPx === null) {
      return {
        calculable: false,
        reason: 'unsupported-unit',
        effectiveShape,
        effectiveSize,
        unsupportedUnits: [effectiveSize.radius.unit],
      };
    }
    rx = radiusPx;
    ry = radiusPx;
  } else {
    if (effectiveShape === 'circle') {
      return {
        calculable: false,
        reason: 'incompatible-size',
        effectiveShape,
        effectiveSize,
        unsupportedUnits: [],
      };
    }
    if (!Number.isFinite(effectiveSize.x.value) || !Number.isFinite(effectiveSize.y.value)) {
      return {
        calculable: false,
        reason: 'non-finite',
        effectiveShape,
        effectiveSize,
        unsupportedUnits: [],
      };
    }
    if (effectiveSize.x.value < 0 || effectiveSize.y.value < 0) {
      return {
        calculable: false,
        reason: 'negative-radius',
        effectiveShape,
        effectiveSize,
        unsupportedUnits: [],
      };
    }
    const rxPx = resolveLengthPercentageToCssPx(effectiveSize.x, boxRect.width);
    const ryPx = resolveLengthPercentageToCssPx(effectiveSize.y, boxRect.height);
    if (rxPx === null || ryPx === null) {
      const units: string[] = [];
      if (rxPx === null && effectiveSize.x.unit !== '%') {
        units.push(effectiveSize.x.unit);
      }
      if (ryPx === null && effectiveSize.y.unit !== '%') {
        units.push(effectiveSize.y.unit);
      }
      return {
        calculable: false,
        reason: 'unsupported-unit',
        effectiveShape,
        effectiveSize,
        unsupportedUnits: [...new Set(units)],
      };
    }
    rx = rxPx;
    ry = ryPx;
  }

  if (!Number.isFinite(rx) || !Number.isFinite(ry)) {
    return {
      calculable: false,
      reason: 'non-finite',
      effectiveShape,
      effectiveSize,
      unsupportedUnits: [],
    };
  }

  const isZeroRadiusX = rx <= 0;
  const isZeroRadiusY = ry <= 0;
  const isDegenerate = isZeroRadiusX || isZeroRadiusY;
  const isExtremeRadius = rx > RADIAL_MAX_SVG_ELLIPSE_RADIUS || ry > RADIAL_MAX_SVG_ELLIPSE_RADIUS;
  const isCenterOutsidePreview =
    localCenter.x < 0 ||
    localCenter.x > boxRect.width ||
    localCenter.y < 0 ||
    localCenter.y > boxRect.height;
  const isCenterOutsideStage =
    center.x < 0 || center.x > stageWidth || center.y < 0 || center.y > stageHeight;

  const canDragCenter =
    !isCenterOutsideStage && positionX.canEditPercentDirectly && positionY.canEditPercentDirectly;

  const canDragRadiusX =
    !isCenterOutsideStage &&
    (effectiveSize.kind === 'extent' ||
      (effectiveSize.kind === 'length' && effectiveSize.radius.unit === 'px') ||
      (effectiveSize.kind === 'radii' &&
        (effectiveSize.x.unit === '%' || effectiveSize.x.unit === 'px')));

  const canDragRadiusY =
    !isCenterOutsideStage &&
    effectiveShape === 'ellipse' &&
    (effectiveSize.kind === 'extent' ||
      (effectiveSize.kind === 'radii' &&
        (effectiveSize.y.unit === '%' || effectiveSize.y.unit === 'px')));

  const canEditStopsOnCanvas = !isCenterOutsideStage && !isDegenerate;

  return {
    calculable: true,
    effectiveShape,
    effectiveSize,
    positionX,
    positionY,
    center,
    localCenter,
    rx,
    ry,
    isZeroRadiusX,
    isZeroRadiusY,
    isDegenerate,
    isExtremeRadius,
    isCenterOutsidePreview,
    isCenterOutsideStage,
    canDragCenter,
    canDragRadiusX,
    canDragRadiusY,
    canEditStopsOnCanvas,
  };
}

export type RadialClampDirection = 'left' | 'right' | 'up' | 'down' | null;

export interface RadialHandlePointLayout {
  /** Actual CSS-spec anchor point in stage space */
  readonly truePoint: Point2D;
  /** Rendered handle center in stage space (after min-stem & stage clamping) */
  readonly handlePoint: Point2D;
  readonly hasMinStem: boolean;
  readonly isClamped: boolean;
  readonly clampDirection: RadialClampDirection;
}

export interface RadialStopHandleLayout {
  readonly id: string;
  readonly index: number;
  readonly percent: number;
  /** Exact point along the rightward CSS gradient ray */
  readonly rayPoint: Point2D;
  /** Pin-offset and stage-clamped interactive handle center */
  readonly handlePoint: Point2D;
  readonly isSelected: boolean;
  readonly isClamped: boolean;
  readonly clampDirection: RadialClampDirection;
}

export interface RadialHandleLayout {
  readonly metrics: RadialHandleMetrics;
  readonly centerHandle: {
    readonly point: Point2D;
    readonly isClamped: boolean;
  };
  readonly radiusXHandle: RadialHandlePointLayout;
  readonly radiusYHandle: RadialHandlePointLayout | null;
  readonly stopRayStart: Point2D;
  readonly stopRayEnd: Point2D;
  readonly stopHitLineStart: Point2D | null;
  readonly stopHitLineEnd: Point2D | null;
  readonly stopPinDirection: 'down' | 'up';
  readonly stopPinY: number;
  /** Paint-ordered stop handles (unselected first, selected last on top) */
  readonly stopHandles: readonly RadialStopHandleLayout[];
  /** True when post-clamp handle circles overlap (e.g. center/radius/stop pinned near stage corner) */
  readonly hasPostClampOverlap: boolean;
  /** True when two or more stop handles are identical or closer than `2 * hitRadius` */
  readonly hasOverlappingStops: boolean;
  readonly overlappingStopIds: readonly string[];
}

function pointDistance(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Computes rendered handle positions for Center, Radius X/Y, and Stop pins with:
 * - Guaranteed disjointness at normal positions (`stopPinOffset > 2 * hitRadius`, `minRadiusStem > 2 * hitRadius`)
 * - Automatic Stop pin flip (`'down'` -> `'up'`) when bottom stage clamping would cause Center/Stop collision
 * - Post-clamp pairwise collision detection and overlapping/duplicate Stop detection
 */
export function computeRadialHandleLayout(
  geometry: ResolvedRadialGeometry,
  stageWidth: number,
  stageHeight: number,
  colorStops: readonly ColorStop[],
  selectedStopId: string | null,
  options?: { readonly coarsePointer?: boolean },
): RadialHandleLayout {
  const metrics = getRadialHandleMetrics(options?.coarsePointer ?? false);
  const minX = metrics.stagePadding;
  const maxX = Math.max(minX, stageWidth - metrics.stagePadding);
  const minY = metrics.stagePadding;
  const maxY = Math.max(minY, stageHeight - metrics.stagePadding);

  const centerClampedX = clampChannel(geometry.center.x, minX, maxX);
  const centerClampedY = clampChannel(geometry.center.y, minY, maxY);
  const centerHandle = {
    point: { x: normalizeZero(centerClampedX), y: normalizeZero(centerClampedY) },
    isClamped:
      Math.abs(centerClampedX - geometry.center.x) > 0.5 ||
      Math.abs(centerClampedY - geometry.center.y) > 0.5,
  };

  // X radius (or Circle radius) on the left (-x)
  const radiusXTrue: Point2D = {
    x: normalizeZero(geometry.center.x - geometry.rx),
    y: geometry.center.y,
  };
  const radiusXHasMinStem = geometry.rx < metrics.minRadiusStem;
  const radiusXRawX = geometry.center.x - Math.max(geometry.rx, metrics.minRadiusStem);
  const radiusXClampedX = clampChannel(radiusXRawX, minX, maxX);
  const radiusXClampedY = clampChannel(geometry.center.y, minY, maxY);
  const radiusXClampDir: RadialClampDirection =
    radiusXRawX < minX - 0.5 ? 'left' : radiusXRawX > maxX + 0.5 ? 'right' : null;
  const radiusXHandle: RadialHandlePointLayout = {
    truePoint: radiusXTrue,
    handlePoint: { x: normalizeZero(radiusXClampedX), y: normalizeZero(radiusXClampedY) },
    hasMinStem: radiusXHasMinStem,
    isClamped: radiusXClampDir !== null || Math.abs(radiusXClampedY - geometry.center.y) > 0.5,
    clampDirection: radiusXClampDir,
  };

  // Y radius (Ellipse only) on the top (-y)
  let radiusYHandle: RadialHandlePointLayout | null = null;
  if (geometry.effectiveShape === 'ellipse') {
    const radiusYTrue: Point2D = {
      x: geometry.center.x,
      y: normalizeZero(geometry.center.y - geometry.ry),
    };
    const radiusYHasMinStem = geometry.ry < metrics.minRadiusStem;
    const radiusYRawY = geometry.center.y - Math.max(geometry.ry, metrics.minRadiusStem);
    const radiusYClampedX = clampChannel(geometry.center.x, minX, maxX);
    const radiusYClampedY = clampChannel(radiusYRawY, minY, maxY);
    const radiusYClampDir: RadialClampDirection =
      radiusYRawY < minY - 0.5 ? 'up' : radiusYRawY > maxY + 0.5 ? 'down' : null;
    radiusYHandle = {
      truePoint: radiusYTrue,
      handlePoint: { x: normalizeZero(radiusYClampedX), y: normalizeZero(radiusYClampedY) },
      hasMinStem: radiusYHasMinStem,
      isClamped: radiusYClampDir !== null || Math.abs(radiusYClampedX - geometry.center.x) > 0.5,
      clampDirection: radiusYClampDir,
    };
  }

  // Stop ray extends rightward (+x) from center to (center.x + rx, center.y)
  const stopRayStart = geometry.center;
  const stopRayEnd: Point2D = {
    x: normalizeZero(geometry.center.x + geometry.rx),
    y: geometry.center.y,
  };

  // Hit-line for tapping empty space on the Stop ray starts past Center's hit circle
  const hitStartOffset = metrics.hitRadius + 2;
  let stopHitLineStart: Point2D | null = null;
  let stopHitLineEnd: Point2D | null = null;
  if (geometry.canEditStopsOnCanvas && geometry.rx > hitStartOffset + 4) {
    const clampedEndX = Math.min(stopRayEnd.x, stageWidth);
    const hitStartX = geometry.center.x + hitStartOffset;
    if (clampedEndX > hitStartX + 2) {
      stopHitLineStart = { x: normalizeZero(hitStartX), y: geometry.center.y };
      stopHitLineEnd = { x: normalizeZero(clampedEndX), y: geometry.center.y };
    }
  }

  // Decide Stop pin vertical direction: default 'down', flip to 'up' if bottom clamping
  // would collide with the Center handle and 'up' provides better clearance
  const minDisjoint = metrics.hitRadius * 2 - 0.5;
  const downPinY = clampChannel(geometry.center.y + metrics.stopPinOffset, minY, maxY);
  const upPinY = clampChannel(geometry.center.y - metrics.stopPinOffset, minY, maxY);
  const downClearance = Math.abs(downPinY - centerHandle.point.y);
  const upClearance = Math.abs(upPinY - centerHandle.point.y);

  let stopPinDirection: 'down' | 'up' = 'down';
  let stopPinY = normalizeZero(downPinY);
  if (downClearance < minDisjoint && upClearance > downClearance + 0.5) {
    stopPinDirection = 'up';
    stopPinY = normalizeZero(upPinY);
  }

  const rawStopHandles: RadialStopHandleLayout[] = [];
  if (geometry.canEditStopsOnCanvas) {
    for (let i = 0; i < colorStops.length; i += 1) {
      const stop = colorStops[i];
      const percent = getStopPercent(stop);
      if (percent === null) {
        continue;
      }
      const rayX = normalizeZero(geometry.center.x + geometry.rx * (percent / 100));
      const clampedX = clampChannel(rayX, minX, maxX);
      const clampDir: RadialClampDirection =
        rayX < minX - 0.5 ? 'left' : rayX > maxX + 0.5 ? 'right' : null;
      rawStopHandles.push({
        id: stop.id,
        index: i,
        percent,
        rayPoint: { x: rayX, y: geometry.center.y },
        handlePoint: { x: normalizeZero(clampedX), y: stopPinY },
        isSelected: stop.id === selectedStopId,
        isClamped: clampDir !== null,
        clampDirection: clampDir,
      });
    }
  }

  // Paint non-selected stops first, selected stop last so it stays on top when overlapping
  const stopHandles: RadialStopHandleLayout[] = [
    ...rawStopHandles.filter((item) => !item.isSelected),
    ...rawStopHandles.filter((item) => item.isSelected),
  ];

  // Post-clamp pairwise collision detection between distinct handle roles
  let hasPostClampOverlap = false;
  if (!geometry.isCenterOutsideStage) {
    if (pointDistance(centerHandle.point, radiusXHandle.handlePoint) < minDisjoint) {
      hasPostClampOverlap = true;
    }
    if (
      radiusYHandle !== null &&
      (pointDistance(centerHandle.point, radiusYHandle.handlePoint) < minDisjoint ||
        pointDistance(radiusXHandle.handlePoint, radiusYHandle.handlePoint) < minDisjoint)
    ) {
      hasPostClampOverlap = true;
    }
    for (const stopHandle of stopHandles) {
      if (
        pointDistance(centerHandle.point, stopHandle.handlePoint) < minDisjoint ||
        pointDistance(radiusXHandle.handlePoint, stopHandle.handlePoint) < minDisjoint ||
        (radiusYHandle !== null &&
          pointDistance(radiusYHandle.handlePoint, stopHandle.handlePoint) < minDisjoint)
      ) {
        hasPostClampOverlap = true;
        break;
      }
    }
  }

  // Identical / closely spaced stop overlap detection
  const overlappingStopIdSet = new Set<string>();
  for (let i = 0; i < rawStopHandles.length; i += 1) {
    for (let j = i + 1; j < rawStopHandles.length; j += 1) {
      if (
        pointDistance(rawStopHandles[i].handlePoint, rawStopHandles[j].handlePoint) < minDisjoint
      ) {
        overlappingStopIdSet.add(rawStopHandles[i].id);
        overlappingStopIdSet.add(rawStopHandles[j].id);
      }
    }
  }

  return {
    metrics,
    centerHandle,
    radiusXHandle,
    radiusYHandle,
    stopRayStart,
    stopRayEnd,
    stopHitLineStart,
    stopHitLineEnd,
    stopPinDirection,
    stopPinY,
    stopHandles,
    hasPostClampOverlap,
    hasOverlappingStops: overlappingStopIdSet.size > 0,
    overlappingStopIds: [...overlappingStopIdSet],
  };
}

/**
 * Projects a stage x-coordinate onto the rightward radial gradient ray
 * (`0%` at `centerX`, `100%` at `centerX + rx`).
 */
export function projectPointToRadialStopPercent(
  centerX: number,
  rx: number,
  pointX: number,
  options?: { readonly clamp?: boolean },
): number {
  if (!Number.isFinite(centerX) || !Number.isFinite(rx) || rx <= 0 || !Number.isFinite(pointX)) {
    return 0;
  }
  const raw = normalizeZero(((pointX - centerX) / rx) * 100);
  return options?.clamp === true ? clampChannel(raw, 0, 100) : raw;
}

export function snapRadialCenterPercent(
  value: number,
  step: number,
  bounds?: { readonly min: number; readonly max: number },
): number {
  if (!Number.isFinite(value)) {
    return 50;
  }
  const snapped =
    Number.isFinite(step) && step > 0 ? normalizeZero(Math.round(value / step) * step) : value;
  if (bounds !== undefined) {
    return clampChannel(snapped, bounds.min, bounds.max);
  }
  return normalizeZero(snapped);
}

export function snapRadialRadiusValue(value: number, step: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const nonNegative = Math.max(0, value);
  if (!Number.isFinite(step) || step <= 0) {
    return normalizeZero(nonNegative);
  }
  return normalizeZero(Math.max(0, Math.round(nonNegative / step) * step));
}

export interface CenterDragOrigin {
  readonly startClientX: number;
  readonly startClientY: number;
  readonly startCenterXPct: number;
  readonly startCenterYPct: number;
  readonly previewRect: Rect2D;
  readonly stageWidth: number;
  readonly stageHeight: number;
  readonly stagePadding: number;
}

/**
 * Computes snapped center `(xPercent, yPercent)` using relative pointer delta
 * from the frozen drag-start snapshot, clamped within the reachable stage bounds.
 */
export function computeRelativeCenterDrag(
  origin: CenterDragOrigin,
  clientX: number,
  clientY: number,
  shiftKey: boolean,
): { readonly xPercent: number; readonly yPercent: number } {
  const { previewRect, stageWidth, stageHeight, stagePadding } = origin;
  if (previewRect.width <= 0 || previewRect.height <= 0) {
    return { xPercent: origin.startCenterXPct, yPercent: origin.startCenterYPct };
  }

  const rawX = origin.startCenterXPct + ((clientX - origin.startClientX) / previewRect.width) * 100;
  const rawY =
    origin.startCenterYPct + ((clientY - origin.startClientY) / previewRect.height) * 100;

  const minStageX = stagePadding;
  const maxStageX = Math.max(minStageX, stageWidth - stagePadding);
  const minStageY = stagePadding;
  const maxStageY = Math.max(minStageY, stageHeight - stagePadding);

  const minPctX = ((minStageX - previewRect.x) / previewRect.width) * 100;
  const maxPctX = ((maxStageX - previewRect.x) / previewRect.width) * 100;
  const minPctY = ((minStageY - previewRect.y) / previewRect.height) * 100;
  const maxPctY = ((maxStageY - previewRect.y) / previewRect.height) * 100;

  const step = shiftKey ? 5 : 1;
  return {
    xPercent: snapRadialCenterPercent(clampChannel(rawX, minPctX, maxPctX), step, {
      min: Math.ceil(minPctX),
      max: Math.floor(maxPctX),
    }),
    yPercent: snapRadialCenterPercent(clampChannel(rawY, minPctY, maxPctY), step, {
      min: Math.ceil(minPctY),
      max: Math.floor(maxPctY),
    }),
  };
}

export interface RadiusDragOrigin {
  readonly startClientCoord: number;
  readonly startRadiusPx: number;
  readonly axisPreviewSize: number;
  readonly targetUnit: '%' | 'px';
}

/**
 * Computes snapped radial radius using relative delta from drag start
 * (`nextRadiusPx = max(0, startRadiusPx + (startClientCoord - clientCoord))`).
 * Because `startRadiusPx` and `startClientCoord` stay frozen for the entire
 * gesture, crossing between min-stem, normal, and stage-clamped states never
 * introduces value jumps.
 */
export function computeRelativeRadiusDrag(
  origin: RadiusDragOrigin,
  clientCoord: number,
  shiftKey: boolean,
): number {
  const deltaPx = origin.startClientCoord - clientCoord;
  const nextRadiusPx = Math.max(0, origin.startRadiusPx + deltaPx);
  if (origin.targetUnit === 'px') {
    return snapRadialRadiusValue(nextRadiusPx, shiftKey ? 10 : 1);
  }
  if (origin.axisPreviewSize <= 0) {
    return 0;
  }
  const nextPercent = (nextRadiusPx / origin.axisPreviewSize) * 100;
  return snapRadialRadiusValue(nextPercent, shiftKey ? 5 : 1);
}

export interface StopDragOrigin {
  readonly startClientX: number;
  readonly startPercent: number;
  readonly startRxPx: number;
}

/**
 * Computes snapped Stop percentage using relative delta from drag start,
 * preventing jumps on stage-clamped or off-center grabbed Stop pins.
 */
export function computeRelativeStopDrag(
  origin: StopDragOrigin,
  clientX: number,
  shiftKey: boolean,
): number {
  if (origin.startRxPx <= 0) {
    return origin.startPercent;
  }
  const raw = origin.startPercent + ((clientX - origin.startClientX) / origin.startRxPx) * 100;
  return snapPercent(raw, shiftKey ? 5 : 1);
}

/**
 * Converts an Extent effective radius `(rx, ry)` into a Custom `RadialSize`:
 * - Circle: `length(round(rx), 'px')`
 * - Ellipse: `radii(x%, y%)` where untouched axes preserve 2-decimal precision
 *   to prevent visual shift during single-axis drag or Inspector switch.
 */
export function convertExtentToCustomSize(
  shape: RadialShape,
  rxPx: number,
  ryPx: number,
  previewWidth: number,
  previewHeight: number,
  override?: {
    readonly axis: 'x' | 'y';
    readonly value: LengthPercentage;
  },
): RadialSize {
  if (shape === 'circle') {
    if (override?.axis === 'x' && override.value.unit !== '%') {
      return circleRadialRadiusSize(override.value);
    }
    return circleRadialRadiusSize(length(Math.max(0, Math.round(rxPx)), 'px'));
  }

  const safeW = previewWidth > 0 ? previewWidth : 100;
  const safeH = previewHeight > 0 ? previewHeight : 100;
  const defaultX = percentage(Math.max(0, roundTo2Decimals((rxPx / safeW) * 100)));
  const defaultY = percentage(Math.max(0, roundTo2Decimals((ryPx / safeH) * 100)));

  if (override?.axis === 'x') {
    return ellipseRadialRadiiSize(override.value, defaultY);
  }
  if (override?.axis === 'y') {
    return ellipseRadialRadiiSize(defaultX, override.value);
  }
  return ellipseRadialRadiiSize(defaultX, defaultY);
}

export interface ShapeSizeConversionResult {
  readonly size: RadialSize;
  readonly conversionKind: 'exact' | 'preserved-unit' | 'fallback-extent';
}

/**
 * Converts a Custom `RadialSize` when toggling `circle` <-> `ellipse`:
 * - `circle -> ellipse`: duplicates the exact `Length` to both axes (0 visual change).
 * - `ellipse -> circle`:
 *   1. If both axes convert strictly to CSS px -> arithmetic mean `round((rx + ry) / 2) px`.
 *   2. Else if both axes share the same relative length unit (e.g. `rem`) -> mean in that unit.
 *   3. Else (unresolvable mixed relative units) -> never guesses; falls back safely to `farthest-corner`.
 */
export function convertCustomRadialSizeForShape(
  currentSize: RadialSize,
  nextShape: RadialShape,
  previewWidth: number,
  previewHeight: number,
): ShapeSizeConversionResult {
  if (currentSize.kind === 'extent') {
    return { size: currentSize, conversionKind: 'exact' };
  }

  if (nextShape === 'ellipse') {
    if (currentSize.kind === 'radii') {
      return { size: currentSize, conversionKind: 'exact' };
    }
    return {
      size: ellipseRadialRadiiSize(currentSize.radius, currentSize.radius),
      conversionKind: 'exact',
    };
  }

  // nextShape === 'circle'
  if (currentSize.kind === 'length') {
    return { size: currentSize, conversionKind: 'exact' };
  }

  const rxPx = resolveLengthPercentageToCssPx(currentSize.x, previewWidth);
  const ryPx = resolveLengthPercentageToCssPx(currentSize.y, previewHeight);
  if (rxPx !== null && ryPx !== null) {
    const meanPx = Math.max(0, Math.round((rxPx + ryPx) / 2));
    return {
      size: circleRadialRadiusSize(length(meanPx, 'px')),
      conversionKind: 'exact',
    };
  }

  if (
    currentSize.x.unit === currentSize.y.unit &&
    isLengthUnit(currentSize.x.unit) &&
    Number.isFinite(currentSize.x.value) &&
    Number.isFinite(currentSize.y.value)
  ) {
    const meanValue = Math.max(
      0,
      roundTo2Decimals((currentSize.x.value + currentSize.y.value) / 2),
    );
    return {
      size: circleRadialRadiusSize(length(meanValue, currentSize.x.unit)),
      conversionKind: 'preserved-unit',
    };
  }

  // Never guess pixel values for mixed/unresolvable relative units
  return {
    size: radialExtentSize('farthest-corner'),
    conversionKind: 'fallback-extent',
  };
}

/**
 * Strictly converts an Ellipse radius value between `%` and `px` (or from an
 * absolute CSS length to `%`/`px`). Returns `null` for relative units (`em`,
 * `rem`, `vw`, etc.) so guessed conversions are strictly forbidden.
 */
export function convertEllipseRadiusUnitExact(
  current: LengthPercentage,
  nextUnit: '%' | 'px',
  axisPreviewSize: number,
): LengthPercentage | null {
  if (!Number.isFinite(current.value)) {
    return null;
  }
  if (current.unit === nextUnit) {
    return current;
  }
  const px = resolveLengthPercentageToCssPx(current, axisPreviewSize);
  if (px === null) {
    return null;
  }
  if (nextUnit === 'px') {
    return length(Math.max(0, roundTo2Decimals(px)), 'px');
  }
  if (!Number.isFinite(axisPreviewSize) || axisPreviewSize <= 0) {
    return null;
  }
  return percentage(Math.max(0, roundTo2Decimals((px / axisPreviewSize) * 100)));
}

/**
 * Strictly converts an absolute CSS `<length>` to `px`.
 * Returns `null` for relative length units (`em`, `rem`, `vw`, etc.).
 */
export function convertLengthToPxExact(current: Length): Length | null {
  const px = resolveLengthToCssPx(current);
  if (px === null) {
    return null;
  }
  return length(Math.max(0, roundTo2Decimals(px)), 'px');
}

/**
 * Helper to compute a valid explicit replacement Circle radius in `px` when
 * the user explicitly opts to replace an unresolvable relative unit.
 */
export function createReplacementCirclePxRadius(
  previewWidth: number,
  previewHeight: number,
): Length {
  const validMin =
    Number.isFinite(previewWidth) &&
    Number.isFinite(previewHeight) &&
    previewWidth > 0 &&
    previewHeight > 0
      ? Math.round(Math.min(previewWidth, previewHeight) / 2)
      : 100;
  return length(Math.max(1, validMin), 'px');
}

export function isSameCenterPositionPercent(
  position: GradientPosition | undefined,
  targetX: number,
  targetY: number,
): boolean {
  if (position === undefined) {
    return targetX === 50 && targetY === 50;
  }
  return (
    position.x.kind === 'value' &&
    position.x.value.unit === '%' &&
    Object.is(position.x.value.value, targetX) &&
    position.y.kind === 'value' &&
    position.y.value.unit === '%' &&
    Object.is(position.y.value.value, targetY)
  );
}
