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

/**
 * Above 2^52 (`4503599627370496`), every finite IEEE-754 float64 is already an
 * exact integer, so rounding to 2 decimal places is a no-op and skipping `* 100`
 * prevents intermediate overflow to `Infinity` for large finite inputs.
 */
const FLOAT64_EXACT_INTEGER_THRESHOLD = 4_503_599_627_370_496;

export function roundTo2Decimals(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  if (Math.abs(value) >= FLOAT64_EXACT_INTEGER_THRESHOLD) {
    return normalizeZero(value);
  }
  const scaled = value * 100;
  if (!Number.isFinite(scaled)) {
    return normalizeZero(value);
  }
  const rounded = Math.round(scaled) / 100;
  return Number.isFinite(rounded) ? normalizeZero(rounded) : normalizeZero(value);
}

/**
 * Computes `(a + b) / 2` without overflowing to `Infinity` when `a + b`
 * exceeds `Number.MAX_VALUE` for large finite inputs.
 */
export function safeArithmeticMean(a: number, b: number): number | null {
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    return null;
  }
  const directSum = a + b;
  const mean = Number.isFinite(directSum) ? directSum / 2 : a / 2 + b / 2;
  return Number.isFinite(mean) ? normalizeZero(mean) : null;
}

export function isAbsoluteLengthUnit(unit: string): boolean {
  return Object.hasOwn(CSS_ABSOLUTE_LENGTH_PX_SCALE, unit);
}

export function isFiniteRadialSize(size: RadialSize): boolean {
  if (size.kind === 'extent') {
    return true;
  }
  if (size.kind === 'length') {
    return Number.isFinite(size.radius.value) && size.radius.value >= 0;
  }
  return (
    Number.isFinite(size.x.value) &&
    size.x.value >= 0 &&
    Number.isFinite(size.y.value) &&
    size.y.value >= 0
  );
}

export function isFiniteGradientPosition(position: GradientPosition): boolean {
  const xOk =
    position.x.kind === 'keyword' ||
    (position.x.kind === 'value' && Number.isFinite(position.x.value.value)) ||
    (position.x.kind === 'edge-offset' && Number.isFinite(position.x.offset.value));
  const yOk =
    position.y.kind === 'keyword' ||
    (position.y.kind === 'value' && Number.isFinite(position.y.value.value)) ||
    (position.y.kind === 'edge-offset' && Number.isFinite(position.y.offset.value));
  return xOk && yOk;
}

/**
 * Converts a CSS absolute `<length>` to CSS pixels exactly.
 * Returns `null` for relative units (`em`, `rem`, `vw`, `vh`, `vmin`, `vmax`),
 * non-finite inputs, or intermediate multiplication overflow.
 */
export function resolveLengthToCssPx(value: Length): number | null {
  if (!Number.isFinite(value.value)) {
    return null;
  }
  const scale = CSS_ABSOLUTE_LENGTH_PX_SCALE[value.unit];
  if (scale === undefined) {
    return null;
  }
  const px = value.value * scale;
  if (!Number.isFinite(px)) {
    return null;
  }
  return normalizeZero(px);
}

/**
 * Converts a `<length-percentage>` to CSS pixels against `referencePx`.
 * Returns `null` when the unit is relative/unresolvable, inputs are invalid,
 * or intermediate arithmetic overflows to a non-finite value.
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
    const px = (value.value / 100) * referencePx;
    if (!Number.isFinite(px)) {
      return null;
    }
    return normalizeZero(px);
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
      const rawLocalPx = hasValidBox ? (pct / 100) * boxSize : null;
      const localPx =
        rawLocalPx !== null && Number.isFinite(rawLocalPx) ? normalizeZero(rawLocalPx) : null;
      return {
        isOmitted: false,
        isExplicitPercent: true,
        canEditPercentDirectly: true,
        localPx,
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
        unsupportedUnit: isAbsoluteLengthUnit(axis.value.unit) ? null : axis.value.unit,
        displayText,
      };
    }

    const rawPercent = hasValidBox ? (px / boxSize) * 100 : null;
    const exactPercent =
      rawPercent !== null && Number.isFinite(rawPercent) ? roundTo2Decimals(rawPercent) : null;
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
    const rawPercent = isTrailingEdge ? 100 - offset.value : offset.value;
    if (!Number.isFinite(rawPercent)) {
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
    const exactPercent = normalizeZero(rawPercent);
    const rawLocalPx = hasValidBox ? (exactPercent / 100) * boxSize : null;
    const localPx =
      rawLocalPx !== null && Number.isFinite(rawLocalPx) ? normalizeZero(rawLocalPx) : null;
    return {
      isOmitted: false,
      isExplicitPercent: false,
      canEditPercentDirectly: false,
      localPx,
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
      unsupportedUnit: isAbsoluteLengthUnit(offset.unit) ? null : offset.unit,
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

  const rawLocalPx = isTrailingEdge ? boxSize - offsetPx : offsetPx;
  if (!Number.isFinite(rawLocalPx)) {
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
  const localPx = normalizeZero(rawLocalPx);
  const rawPercent = (localPx / boxSize) * 100;
  const exactPercent = Number.isFinite(rawPercent) ? roundTo2Decimals(rawPercent) : null;
  return {
    isOmitted: false,
    isExplicitPercent: false,
    canEditPercentDirectly: false,
    localPx,
    exactPercent,
    canExactConvertToPercent: exactPercent !== null,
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
    const hasPositionOverflow =
      (positionX.localPx === null && positionX.unsupportedUnit === null) ||
      (positionY.localPx === null && positionY.unsupportedUnit === null);
    return {
      calculable: false,
      reason:
        !hasPositionOverflow && positionUnsupportedUnits.length > 0
          ? 'unsupported-unit'
          : 'non-finite',
      effectiveShape,
      effectiveSize,
      unsupportedUnits: !hasPositionOverflow ? [...new Set(positionUnsupportedUnits)] : [],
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
    const distLeft = Math.abs(localCenter.x);
    const distRight = Math.abs(boxRect.width - localCenter.x);
    const distTop = Math.abs(localCenter.y);
    const distBottom = Math.abs(boxRect.height - localCenter.y);
    if (
      !Number.isFinite(distLeft) ||
      !Number.isFinite(distRight) ||
      !Number.isFinite(distTop) ||
      !Number.isFinite(distBottom)
    ) {
      return {
        calculable: false,
        reason: 'non-finite',
        effectiveShape,
        effectiveSize,
        unsupportedUnits: [],
      };
    }

    const dxMin = Math.min(distLeft, distRight);
    const dxMax = Math.max(distLeft, distRight);
    const dyMin = Math.min(distTop, distBottom);
    const dyMax = Math.max(distTop, distBottom);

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
      if (isAbsoluteLengthUnit(effectiveSize.radius.unit)) {
        return {
          calculable: false,
          reason: 'non-finite',
          effectiveShape,
          effectiveSize,
          unsupportedUnits: [],
        };
      }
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
      const xIsRelative =
        rxPx === null &&
        effectiveSize.x.unit !== '%' &&
        !isAbsoluteLengthUnit(effectiveSize.x.unit);
      const yIsRelative =
        ryPx === null &&
        effectiveSize.y.unit !== '%' &&
        !isAbsoluteLengthUnit(effectiveSize.y.unit);
      const hasOverflow = (rxPx === null && !xIsRelative) || (ryPx === null && !yIsRelative);
      const units: string[] = [];
      if (xIsRelative) {
        units.push(effectiveSize.x.unit);
      }
      if (yIsRelative) {
        units.push(effectiveSize.y.unit);
      }
      return {
        calculable: false,
        reason: !hasOverflow && units.length > 0 ? 'unsupported-unit' : 'non-finite',
        effectiveShape,
        effectiveSize,
        unsupportedUnits: !hasOverflow ? [...new Set(units)] : [],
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

  const canConvertExtent =
    effectiveSize.kind !== 'extent' ||
    convertExtentToCustomSize(effectiveShape, rx, ry, boxRect.width, boxRect.height) !== null;

  const canDragCenter =
    !isCenterOutsideStage && positionX.canEditPercentDirectly && positionY.canEditPercentDirectly;

  const canDragRadiusX =
    !isCenterOutsideStage &&
    ((effectiveSize.kind === 'extent' && canConvertExtent) ||
      (effectiveSize.kind === 'length' && effectiveSize.radius.unit === 'px') ||
      (effectiveSize.kind === 'radii' &&
        (effectiveSize.x.unit === '%' || effectiveSize.x.unit === 'px')));

  const canDragRadiusY =
    !isCenterOutsideStage &&
    effectiveShape === 'ellipse' &&
    ((effectiveSize.kind === 'extent' && canConvertExtent) ||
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
  const distance = Math.hypot(a.x - b.x, a.y - b.y);
  return Number.isFinite(distance) ? distance : Number.POSITIVE_INFINITY;
}

/**
 * Clamps `value` into `[min, max]` while preserving the sign of `±Infinity`
 * (`+Infinity -> max`, `-Infinity -> min`) so overflowed coordinates clamp to
 * the correct edge rather than collapsing to `min`.
 */
function clampSignedFinite(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) {
    return normalizeZero(min);
  }
  if (value === Number.POSITIVE_INFINITY) {
    return normalizeZero(max);
  }
  if (value === Number.NEGATIVE_INFINITY) {
    return normalizeZero(min);
  }
  return normalizeZero(Math.min(max, Math.max(min, value)));
}

/**
 * Computes rendered handle positions for Center, Radius X/Y, and Stop pins with:
 * - Guaranteed disjointness at normal positions (`stopPinOffset > 2 * hitRadius`, `minRadiusStem > 2 * hitRadius`)
 * - Automatic Stop pin flip (`'down'` -> `'up'`) when bottom stage clamping would cause Center/Stop collision
 * - Post-clamp pairwise collision detection and overlapping/duplicate Stop detection
 * - Strictly finite, bounded SVG coordinates even for extreme radii or stop percentages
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
  const safeStageW = Number.isFinite(stageWidth) && stageWidth > 0 ? stageWidth : 0;
  const safeStageH = Number.isFinite(stageHeight) && stageHeight > 0 ? stageHeight : 0;
  const minX = Math.min(metrics.stagePadding, safeStageW);
  const maxX = Math.max(minX, safeStageW - metrics.stagePadding);
  const minY = Math.min(metrics.stagePadding, safeStageH);
  const maxY = Math.max(minY, safeStageH - metrics.stagePadding);

  const centerClampedX = clampSignedFinite(geometry.center.x, minX, maxX);
  const centerClampedY = clampSignedFinite(geometry.center.y, minY, maxY);
  const centerHandle = {
    point: { x: centerClampedX, y: centerClampedY },
    isClamped:
      Math.abs(centerClampedX - geometry.center.x) > 0.5 ||
      Math.abs(centerClampedY - geometry.center.y) > 0.5,
  };

  // X radius (or Circle radius) on the left (-x)
  const radiusXHasMinStem = geometry.rx < metrics.minRadiusStem;
  const radiusXRawX = geometry.center.x - Math.max(geometry.rx, metrics.minRadiusStem);
  const radiusXClampedX = clampSignedFinite(radiusXRawX, minX, maxX);
  const radiusXClampedY = clampSignedFinite(geometry.center.y, minY, maxY);
  const radiusXRawTrueX = geometry.center.x - geometry.rx;
  const radiusXTrue: Point2D = {
    x: Number.isFinite(radiusXRawTrueX) ? normalizeZero(radiusXRawTrueX) : radiusXClampedX,
    y: Number.isFinite(geometry.center.y) ? normalizeZero(geometry.center.y) : radiusXClampedY,
  };
  const radiusXClampDir: RadialClampDirection =
    radiusXRawX < minX - 0.5 ? 'left' : radiusXRawX > maxX + 0.5 ? 'right' : null;
  const radiusXHandle: RadialHandlePointLayout = {
    truePoint: radiusXTrue,
    handlePoint: { x: radiusXClampedX, y: radiusXClampedY },
    hasMinStem: radiusXHasMinStem,
    isClamped: radiusXClampDir !== null || Math.abs(radiusXClampedY - geometry.center.y) > 0.5,
    clampDirection: radiusXClampDir,
  };

  // Y radius (Ellipse only) on the top (-y)
  let radiusYHandle: RadialHandlePointLayout | null = null;
  if (geometry.effectiveShape === 'ellipse') {
    const radiusYHasMinStem = geometry.ry < metrics.minRadiusStem;
    const radiusYRawY = geometry.center.y - Math.max(geometry.ry, metrics.minRadiusStem);
    const radiusYClampedX = clampSignedFinite(geometry.center.x, minX, maxX);
    const radiusYClampedY = clampSignedFinite(radiusYRawY, minY, maxY);
    const radiusYRawTrueY = geometry.center.y - geometry.ry;
    const radiusYTrue: Point2D = {
      x: Number.isFinite(geometry.center.x) ? normalizeZero(geometry.center.x) : radiusYClampedX,
      y: Number.isFinite(radiusYRawTrueY) ? normalizeZero(radiusYRawTrueY) : radiusYClampedY,
    };
    const radiusYClampDir: RadialClampDirection =
      radiusYRawY < minY - 0.5 ? 'up' : radiusYRawY > maxY + 0.5 ? 'down' : null;
    radiusYHandle = {
      truePoint: radiusYTrue,
      handlePoint: { x: radiusYClampedX, y: radiusYClampedY },
      hasMinStem: radiusYHasMinStem,
      isClamped: radiusYClampDir !== null || Math.abs(radiusYClampedX - geometry.center.x) > 0.5,
      clampDirection: radiusYClampDir,
    };
  }

  // Stop ray extends rightward (+x) from center to min(center.x + rx, stageWidth)
  // Clamping SVG ray endpoints to stage bounds guarantees finite coordinates even for huge radii.
  const stopRayStart: Point2D = {
    x: clampSignedFinite(geometry.center.x, 0, safeStageW),
    y: clampSignedFinite(geometry.center.y, 0, safeStageH),
  };
  const stopRayEnd: Point2D = {
    x: clampSignedFinite(geometry.center.x + geometry.rx, 0, safeStageW),
    y: stopRayStart.y,
  };

  // Hit-line for tapping empty space on the Stop ray starts past Center's hit circle
  const hitStartOffset = metrics.hitRadius + 2;
  let stopHitLineStart: Point2D | null = null;
  let stopHitLineEnd: Point2D | null = null;
  if (geometry.canEditStopsOnCanvas && geometry.rx > hitStartOffset + 4) {
    const clampedEndX = stopRayEnd.x;
    const hitStartX = geometry.center.x + hitStartOffset;
    if (Number.isFinite(hitStartX) && clampedEndX > hitStartX + 2) {
      stopHitLineStart = { x: normalizeZero(hitStartX), y: stopRayStart.y };
      stopHitLineEnd = { x: normalizeZero(clampedEndX), y: stopRayStart.y };
    }
  }

  // Decide Stop pin vertical direction: default 'down', flip to 'up' if bottom clamping
  // would collide with the Center handle and 'up' provides better clearance
  const minDisjoint = metrics.hitRadius * 2 - 0.5;
  const downPinY = clampSignedFinite(geometry.center.y + metrics.stopPinOffset, minY, maxY);
  const upPinY = clampSignedFinite(geometry.center.y - metrics.stopPinOffset, minY, maxY);
  const downClearance = Math.abs(downPinY - centerHandle.point.y);
  const upClearance = Math.abs(upPinY - centerHandle.point.y);

  let stopPinDirection: 'down' | 'up' = 'down';
  let stopPinY = downPinY;
  if (downClearance < minDisjoint && upClearance > downClearance + 0.5) {
    stopPinDirection = 'up';
    stopPinY = upPinY;
  }

  const rawStopHandles: RadialStopHandleLayout[] = [];
  if (geometry.canEditStopsOnCanvas) {
    for (let i = 0; i < colorStops.length; i += 1) {
      const stop = colorStops[i];
      const percent = getStopPercent(stop);
      if (percent === null || !Number.isFinite(percent)) {
        continue;
      }
      const rawRayX = geometry.center.x + geometry.rx * (percent / 100);
      const clampedX = clampSignedFinite(rawRayX, minX, maxX);
      const clampDir: RadialClampDirection =
        rawRayX < minX - 0.5 ? 'left' : rawRayX > maxX + 0.5 ? 'right' : null;
      const safeRayX = Number.isFinite(rawRayX) ? normalizeZero(rawRayX) : clampedX;
      rawStopHandles.push({
        id: stop.id,
        index: i,
        percent,
        rayPoint: { x: safeRayX, y: stopRayStart.y },
        handlePoint: { x: clampedX, y: stopPinY },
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

export interface RadialRepeatingGuideLayout {
  readonly startX: number;
  readonly endX: number;
  readonly y: number;
  readonly showRing: boolean;
  readonly ringRx: number;
  readonly ringRy: number;
}

/**
 * Computes strictly finite, stage-bounded SVG coordinates for the repeating
 * radial base-period highlight span and optional cycle-boundary ellipse ring.
 */
export function computeRadialRepeatingGuide(
  geometry: ResolvedRadialGeometry,
  repeatingPeriod: {
    readonly startPercent: number;
    readonly endPercent: number;
    readonly isDegenerate: boolean;
  } | null,
  stageWidth: number,
  stageHeight: number,
): RadialRepeatingGuideLayout | null {
  if (
    repeatingPeriod === null ||
    repeatingPeriod.isDegenerate ||
    !geometry.canEditStopsOnCanvas ||
    !Number.isFinite(stageWidth) ||
    stageWidth <= 0 ||
    !Number.isFinite(stageHeight) ||
    stageHeight <= 0 ||
    !Number.isFinite(repeatingPeriod.startPercent) ||
    !Number.isFinite(repeatingPeriod.endPercent)
  ) {
    return null;
  }

  const rawStartX = geometry.center.x + geometry.rx * (repeatingPeriod.startPercent / 100);
  const rawEndX = geometry.center.x + geometry.rx * (repeatingPeriod.endPercent / 100);
  if (Number.isNaN(rawStartX) || Number.isNaN(rawEndX)) {
    return null;
  }

  const clampedStartX = clampSignedFinite(rawStartX, 0, stageWidth);
  const clampedEndX = clampSignedFinite(rawEndX, 0, stageWidth);
  const startX = Math.min(clampedStartX, clampedEndX);
  const endX = Math.max(clampedStartX, clampedEndX);
  const y = clampSignedFinite(geometry.center.y, 0, stageHeight);

  const ringFactor = repeatingPeriod.endPercent / 100;
  const ringRx = geometry.rx * ringFactor;
  const ringRy = geometry.ry * ringFactor;
  const showRing =
    !geometry.isExtremeRadius &&
    repeatingPeriod.endPercent > 0 &&
    repeatingPeriod.endPercent < 100 &&
    Math.abs(geometry.center.x) <= RADIAL_MAX_SVG_ELLIPSE_RADIUS &&
    Math.abs(geometry.center.y) <= RADIAL_MAX_SVG_ELLIPSE_RADIUS &&
    Number.isFinite(ringRx) &&
    Number.isFinite(ringRy) &&
    ringRx >= 0 &&
    ringRy >= 0 &&
    ringRx <= RADIAL_MAX_SVG_ELLIPSE_RADIUS &&
    ringRy <= RADIAL_MAX_SVG_ELLIPSE_RADIUS;

  return {
    startX,
    endX,
    y,
    showRing,
    ringRx: showRing ? normalizeZero(ringRx) : 0,
    ringRy: showRing ? normalizeZero(ringRy) : 0,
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
  const delta = pointX - centerX;
  if (!Number.isFinite(delta)) {
    return options?.clamp === true ? (pointX < centerX ? 0 : 100) : 0;
  }
  const raw = (delta / rx) * 100;
  if (!Number.isFinite(raw)) {
    return options?.clamp === true ? (delta < 0 ? 0 : 100) : 0;
  }
  const normalized = normalizeZero(raw);
  return options?.clamp === true ? clampChannel(normalized, 0, 100) : normalized;
}

export function snapRadialCenterPercent(
  value: number,
  step: number,
  bounds?: { readonly min: number; readonly max: number },
): number {
  if (!Number.isFinite(value)) {
    return 50;
  }
  let snapped = value;
  if (Number.isFinite(step) && step > 0) {
    const quotient = value / step;
    if (Number.isFinite(quotient)) {
      const candidate = Math.round(quotient) * step;
      if (Number.isFinite(candidate)) {
        snapped = candidate;
      }
    }
  }
  if (bounds !== undefined && Number.isFinite(bounds.min) && Number.isFinite(bounds.max)) {
    const min = Math.min(bounds.min, bounds.max);
    const max = Math.max(bounds.min, bounds.max);
    return clampChannel(snapped, min, max);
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
  const quotient = nonNegative / step;
  if (!Number.isFinite(quotient)) {
    return normalizeZero(nonNegative);
  }
  const candidate = Math.round(quotient) * step;
  if (!Number.isFinite(candidate)) {
    return normalizeZero(nonNegative);
  }
  return normalizeZero(Math.max(0, candidate));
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
  const fallbackX = Number.isFinite(origin.startCenterXPct)
    ? normalizeZero(origin.startCenterXPct)
    : 50;
  const fallbackY = Number.isFinite(origin.startCenterYPct)
    ? normalizeZero(origin.startCenterYPct)
    : 50;
  const { previewRect, stageWidth, stageHeight, stagePadding } = origin;
  if (
    !Number.isFinite(previewRect.x) ||
    !Number.isFinite(previewRect.y) ||
    !Number.isFinite(previewRect.width) ||
    !Number.isFinite(previewRect.height) ||
    previewRect.width <= 0 ||
    previewRect.height <= 0 ||
    !Number.isFinite(stageWidth) ||
    !Number.isFinite(stageHeight) ||
    !Number.isFinite(stagePadding) ||
    !Number.isFinite(origin.startClientX) ||
    !Number.isFinite(origin.startClientY) ||
    !Number.isFinite(clientX) ||
    !Number.isFinite(clientY)
  ) {
    return { xPercent: fallbackX, yPercent: fallbackY };
  }

  const rawX = fallbackX + ((clientX - origin.startClientX) / previewRect.width) * 100;
  const rawY = fallbackY + ((clientY - origin.startClientY) / previewRect.height) * 100;

  const minStageX = stagePadding;
  const maxStageX = Math.max(minStageX, stageWidth - stagePadding);
  const minStageY = stagePadding;
  const maxStageY = Math.max(minStageY, stageHeight - stagePadding);

  const minPctX = ((minStageX - previewRect.x) / previewRect.width) * 100;
  const maxPctX = ((maxStageX - previewRect.x) / previewRect.width) * 100;
  const minPctY = ((minStageY - previewRect.y) / previewRect.height) * 100;
  const maxPctY = ((maxStageY - previewRect.y) / previewRect.height) * 100;

  if (
    !Number.isFinite(minPctX) ||
    !Number.isFinite(maxPctX) ||
    !Number.isFinite(minPctY) ||
    !Number.isFinite(maxPctY)
  ) {
    return { xPercent: fallbackX, yPercent: fallbackY };
  }

  const clampedX = Number.isFinite(rawX) ? clampSignedFinite(rawX, minPctX, maxPctX) : fallbackX;
  const clampedY = Number.isFinite(rawY) ? clampSignedFinite(rawY, minPctY, maxPctY) : fallbackY;
  const step = shiftKey ? 5 : 1;
  return {
    xPercent: snapRadialCenterPercent(clampedX, step, {
      min: Math.ceil(minPctX),
      max: Math.floor(maxPctX),
    }),
    yPercent: snapRadialCenterPercent(clampedY, step, {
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
  if (
    !Number.isFinite(origin.startClientCoord) ||
    !Number.isFinite(origin.startRadiusPx) ||
    !Number.isFinite(clientCoord)
  ) {
    return 0;
  }
  const deltaPx = origin.startClientCoord - clientCoord;
  if (!Number.isFinite(deltaPx)) {
    return snapRadialRadiusValue(origin.startRadiusPx, origin.targetUnit === 'px' ? 1 : 1);
  }
  const sumPx = origin.startRadiusPx + deltaPx;
  const nextRadiusPx = Number.isFinite(sumPx)
    ? Math.max(0, sumPx)
    : Math.max(0, origin.startRadiusPx);
  if (origin.targetUnit === 'px') {
    return snapRadialRadiusValue(nextRadiusPx, shiftKey ? 10 : 1);
  }
  if (!Number.isFinite(origin.axisPreviewSize) || origin.axisPreviewSize <= 0) {
    return 0;
  }
  const nextPercent = (nextRadiusPx / origin.axisPreviewSize) * 100;
  if (!Number.isFinite(nextPercent)) {
    const startPercent = (Math.max(0, origin.startRadiusPx) / origin.axisPreviewSize) * 100;
    return Number.isFinite(startPercent)
      ? snapRadialRadiusValue(startPercent, shiftKey ? 5 : 1)
      : 0;
  }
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
  const safeStartPercent = Number.isFinite(origin.startPercent)
    ? clampChannel(origin.startPercent, 0, 100)
    : 0;
  if (
    !Number.isFinite(origin.startClientX) ||
    !Number.isFinite(origin.startRxPx) ||
    origin.startRxPx <= 0 ||
    !Number.isFinite(clientX)
  ) {
    return safeStartPercent;
  }
  const deltaPx = clientX - origin.startClientX;
  if (!Number.isFinite(deltaPx)) {
    return safeStartPercent;
  }
  const deltaPct = (deltaPx / origin.startRxPx) * 100;
  if (!Number.isFinite(deltaPct)) {
    return deltaPx >= 0 ? 100 : 0;
  }
  const raw = origin.startPercent + deltaPct;
  if (!Number.isFinite(raw)) {
    return deltaPct >= 0 ? 100 : 0;
  }
  return snapPercent(raw, shiftKey ? 5 : 1);
}

/**
 * Converts an Extent effective radius `(rx, ry)` into a Custom `RadialSize`:
 * - Circle: `length(round(rx), 'px')`
 * - Ellipse: `radii(x%, y%)` where untouched axes preserve 2-decimal precision
 *   to prevent visual shift during single-axis drag or Inspector switch.
 *
 * Returns `null` when inputs are invalid or intermediate unit conversion
 * overflows to a non-finite value (never silently substitutes fallback sizes).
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
): RadialSize | null {
  if (!Number.isFinite(rxPx) || !Number.isFinite(ryPx) || rxPx < 0 || ryPx < 0) {
    return null;
  }
  if (
    override !== undefined &&
    (!Number.isFinite(override.value.value) || override.value.value < 0)
  ) {
    return null;
  }

  if (shape === 'circle') {
    if (override?.axis === 'x' && override.value.unit !== '%') {
      return circleRadialRadiusSize(override.value);
    }
    const roundedRx = Math.round(rxPx);
    if (!Number.isFinite(roundedRx)) {
      return null;
    }
    return circleRadialRadiusSize(length(normalizeZero(Math.max(0, roundedRx)), 'px'));
  }

  let nextX: LengthPercentage;
  if (override?.axis === 'x') {
    nextX = override.value;
  } else {
    if (!Number.isFinite(previewWidth) || previewWidth <= 0) {
      return null;
    }
    const rawPctX = (rxPx / previewWidth) * 100;
    if (!Number.isFinite(rawPctX)) {
      return null;
    }
    const roundedX = roundTo2Decimals(Math.max(0, rawPctX));
    if (!Number.isFinite(roundedX)) {
      return null;
    }
    nextX = percentage(roundedX);
  }

  let nextY: LengthPercentage;
  if (override?.axis === 'y') {
    nextY = override.value;
  } else {
    if (!Number.isFinite(previewHeight) || previewHeight <= 0) {
      return null;
    }
    const rawPctY = (ryPx / previewHeight) * 100;
    if (!Number.isFinite(rawPctY)) {
      return null;
    }
    const roundedY = roundTo2Decimals(Math.max(0, rawPctY));
    if (!Number.isFinite(roundedY)) {
      return null;
    }
    nextY = percentage(roundedY);
  }

  return ellipseRadialRadiiSize(nextX, nextY);
}

export type ExtentToCustomConversionResult =
  | {
      readonly conversionKind: 'exact';
      readonly size: RadialSize;
    }
  | {
      readonly conversionKind: 'fallback-replace';
      readonly reason: RadialGeometryFailureReason;
      readonly unsupportedUnits: readonly string[];
      readonly replacementSize: RadialSize;
    };

/**
 * Resolves an Extent-sized `RadialGradient` into a Custom `RadialSize` using
 * its exact effective CSS radii for the given preview dimensions.
 *
 * When effective radii cannot be calculated (e.g. relative-unit center `10rem`,
 * invalid preview dimensions, or arithmetic overflow), returns
 * `conversionKind: 'fallback-replace'` with a suggested explicit replacement
 * instead of silently replacing the model.
 */
export function resolveExtentToCustomConversion(
  gradient: RadialGradient,
  previewWidth: number,
  previewHeight: number,
): ExtentToCustomConversionResult {
  const effectiveShape = resolveEffectiveRadialShape(gradient);
  const replacementSize: RadialSize =
    effectiveShape === 'circle'
      ? circleRadialRadiusSize(createReplacementCirclePxRadius(previewWidth, previewHeight))
      : ellipseRadialRadiiSize(percentage(50), percentage(50));

  const geom = computeRadialGeometry(
    gradient,
    { x: 0, y: 0, width: previewWidth, height: previewHeight },
    previewWidth,
    previewHeight,
  );
  if (!geom.calculable) {
    return {
      conversionKind: 'fallback-replace',
      reason: geom.reason,
      unsupportedUnits: geom.unsupportedUnits,
      replacementSize,
    };
  }

  const converted = convertExtentToCustomSize(
    effectiveShape,
    geom.rx,
    geom.ry,
    previewWidth,
    previewHeight,
  );
  if (converted === null) {
    return {
      conversionKind: 'fallback-replace',
      reason: 'non-finite',
      unsupportedUnits: [],
      replacementSize,
    };
  }

  return {
    conversionKind: 'exact',
    size: converted,
  };
}

export interface ShapeSizeConversionResult {
  readonly size: RadialSize;
  readonly conversionKind: 'exact' | 'preserved-unit' | 'fallback-extent';
}

/**
 * Converts a Custom `RadialSize` when toggling `circle` <-> `ellipse`:
 * - `circle -> ellipse`: duplicates the exact `Length` to both axes (0 visual change).
 * - `ellipse -> circle`:
 *   1. If both axes convert strictly to finite CSS px -> overflow-safe arithmetic mean `round((rx + ry) / 2) px`.
 *   2. Else if both axes share the same finite length unit (e.g. `rem`) -> overflow-safe mean in that unit.
 *   3. Else (unresolvable mixed relative units or overflow) -> never guesses; signals `fallback-extent` (`farthest-corner`)
 *      so callers can require explicit user confirmation rather than silently replacing Custom radii.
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
    if (!Number.isFinite(currentSize.radius.value) || currentSize.radius.value < 0) {
      return {
        size: radialExtentSize('farthest-corner'),
        conversionKind: 'fallback-extent',
      };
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

  if (
    !Number.isFinite(currentSize.x.value) ||
    !Number.isFinite(currentSize.y.value) ||
    currentSize.x.value < 0 ||
    currentSize.y.value < 0
  ) {
    return {
      size: radialExtentSize('farthest-corner'),
      conversionKind: 'fallback-extent',
    };
  }

  const rxPx = resolveLengthPercentageToCssPx(currentSize.x, previewWidth);
  const ryPx = resolveLengthPercentageToCssPx(currentSize.y, previewHeight);
  if (rxPx !== null && ryPx !== null) {
    const meanPxRaw = safeArithmeticMean(rxPx, ryPx);
    if (meanPxRaw !== null) {
      const meanPx = Math.round(Math.max(0, meanPxRaw));
      if (Number.isFinite(meanPx)) {
        return {
          size: circleRadialRadiusSize(length(normalizeZero(meanPx), 'px')),
          conversionKind: 'exact',
        };
      }
    }
  }

  if (currentSize.x.unit === currentSize.y.unit && isLengthUnit(currentSize.x.unit)) {
    const meanRaw = safeArithmeticMean(currentSize.x.value, currentSize.y.value);
    if (meanRaw !== null) {
      const meanValue = roundTo2Decimals(Math.max(0, meanRaw));
      if (Number.isFinite(meanValue)) {
        return {
          size: circleRadialRadiusSize(length(meanValue, currentSize.x.unit)),
          conversionKind: 'preserved-unit',
        };
      }
    }
  }

  // Never guess pixel values for mixed/unresolvable relative units or overflowed values
  return {
    size: radialExtentSize('farthest-corner'),
    conversionKind: 'fallback-extent',
  };
}

/**
 * Strictly converts an Ellipse radius value between `%` and `px` (or from an
 * absolute CSS length to `%`/`px`). Returns `null` for relative units (`em`,
 * `rem`, `vw`, etc.) or intermediate overflow so guessed/non-finite values
 * are strictly forbidden.
 */
export function convertEllipseRadiusUnitExact(
  current: LengthPercentage,
  nextUnit: '%' | 'px',
  axisPreviewSize: number,
): LengthPercentage | null {
  if (!Number.isFinite(current.value) || current.value < 0) {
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
    const roundedPx = roundTo2Decimals(Math.max(0, px));
    return Number.isFinite(roundedPx) ? length(roundedPx, 'px') : null;
  }
  if (!Number.isFinite(axisPreviewSize) || axisPreviewSize <= 0) {
    return null;
  }
  const rawPct = (px / axisPreviewSize) * 100;
  if (!Number.isFinite(rawPct)) {
    return null;
  }
  const roundedPct = roundTo2Decimals(Math.max(0, rawPct));
  return Number.isFinite(roundedPct) ? percentage(roundedPct) : null;
}

/**
 * Strictly converts an absolute CSS `<length>` to `px`.
 * Returns `null` for relative length units (`em`, `rem`, `vw`, etc.) or overflow.
 */
export function convertLengthToPxExact(current: Length): Length | null {
  if (!Number.isFinite(current.value) || current.value < 0) {
    return null;
  }
  const px = resolveLengthToCssPx(current);
  if (px === null) {
    return null;
  }
  const roundedPx = roundTo2Decimals(Math.max(0, px));
  return Number.isFinite(roundedPx) ? length(roundedPx, 'px') : null;
}

/**
 * Helper to compute a valid explicit replacement Circle radius in `px` when
 * the user explicitly opts to replace an unresolvable relative unit.
 */
export function createReplacementCirclePxRadius(
  previewWidth: number,
  previewHeight: number,
): Length {
  const halfMin =
    Number.isFinite(previewWidth) &&
    Number.isFinite(previewHeight) &&
    previewWidth > 0 &&
    previewHeight > 0
      ? Math.round(Math.min(previewWidth, previewHeight) / 2)
      : 100;
  const validMin = Number.isFinite(halfMin) ? halfMin : 100;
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
