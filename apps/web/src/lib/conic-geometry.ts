import {
  angle,
  isAngle,
  isAnglePercentage,
  isColorStop,
  isLengthPercentage,
  percentage,
  type Angle,
  type AnglePercentage,
  type AngleUnit,
  type ColorStop,
  type ConicGradient,
  type Gradient,
  type GradientKind,
  type GradientStop,
  type PercentageUnit,
  type StopPosition,
} from '@gradator/core';
import { clampChannel, normalizeHue, normalizeZero } from './color-adapter.ts';
import {
  CANVAS_HANDLE_HIT_RADIUS,
  computeAngleFromCenter,
  type Point2D,
  type Rect2D,
} from './linear-geometry.ts';
import { resolveRadialPositionAxis, type ResolvedPositionAxis } from './radial-geometry.ts';

export const CONIC_STOP_UNITS = ['%', 'deg', 'rad', 'grad', 'turn'] as const;

export type ConicStopUnit = AngleUnit | PercentageUnit;

export const CONIC_ANGLE_UNITS = ['deg', 'rad', 'grad', 'turn'] as const;

export const TWO_PI = 2 * Math.PI;

/**
 * Minimum stage dimension (px) required for safe direct manipulation of the
 * Conic wheel on Canvas. Narrower stages fall back cleanly to Inspector / StopList.
 */
export const CONIC_MIN_INTERACTIVE_STAGE_SIZE = 160;

/**
 * Pointer distance threshold (px) from the conic center below which angular
 * drag updates are ignored to avoid singularity jitter near the pivot.
 */
export const CONIC_CENTER_DEADZONE_PX = 4;

/**
 * Fine-pointer (desktop) handle metrics:
 * - `hitRadius = 18px` (`minSeparation = 36px`, matching Linear / Radial)
 * - `preferredStep = 40px > 36px` guarantees disjoint concentric tiers
 */
export const CONIC_FINE_HANDLE_HIT_RADIUS = CANVAS_HANDLE_HIT_RADIUS;
export const CONIC_FINE_PREFERRED_STEP = 40;
export const CONIC_FINE_STAGE_PADDING = 20;

/**
 * Coarse-pointer (touch/mobile) handle metrics:
 * - `hitRadius = 22px` (`minSeparation = 44px`, satisfying >= 44px touch targets)
 * - `preferredStep = 45px > 44px` guarantees strictly disjoint concentric tiers
 *   even for collinear Center -> Start -> 0% -> 100% handles on a 316px stage
 */
export const CONIC_COARSE_HANDLE_HIT_RADIUS = 22;
export const CONIC_COARSE_PREFERRED_STEP = 45;
export const CONIC_COARSE_STAGE_PADDING = 22;

const FLOAT64_EXACT_INTEGER_THRESHOLD = 4_503_599_627_370_496;

/**
 * Exact integer scales for rational conic units (in units of 1/3600 turn):
 * 1 turn = 3600, 1% = 36, 1deg = 10, 1grad = 9.
 */
const RATIONAL_CONIC_SCALE: Readonly<Record<Exclude<ConicStopUnit, 'rad'>, number>> = {
  turn: 3600,
  '%': 36,
  deg: 10,
  grad: 9,
};

export interface ConicHandleMetrics {
  readonly hitRadius: number;
  readonly minSeparation: number;
  readonly preferredStep: number;
  readonly stagePadding: number;
}

export function getConicHandleMetrics(coarsePointer: boolean): ConicHandleMetrics {
  if (coarsePointer) {
    return {
      hitRadius: CONIC_COARSE_HANDLE_HIT_RADIUS,
      minSeparation: CONIC_COARSE_HANDLE_HIT_RADIUS * 2,
      preferredStep: CONIC_COARSE_PREFERRED_STEP,
      stagePadding: CONIC_COARSE_STAGE_PADDING,
    };
  }
  return {
    hitRadius: CONIC_FINE_HANDLE_HIT_RADIUS,
    minSeparation: CONIC_FINE_HANDLE_HIT_RADIUS * 2,
    preferredStep: CONIC_FINE_PREFERRED_STEP,
    stagePadding: CONIC_FINE_STAGE_PADDING,
  };
}

export function roundToDecimals(value: number, decimals: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  if (decimals <= 0) {
    return normalizeZero(Math.round(value));
  }
  if (Math.abs(value) >= FLOAT64_EXACT_INTEGER_THRESHOLD) {
    return normalizeZero(value);
  }
  const factor = 10 ** decimals;
  const scaled = value * factor;
  if (!Number.isFinite(scaled)) {
    return normalizeZero(value);
  }
  const rounded = Math.round(scaled) / factor;
  return Number.isFinite(rounded) ? normalizeZero(rounded) : normalizeZero(value);
}

export function getConicUnitPeriod(unit: ConicStopUnit): number {
  switch (unit) {
    case '%':
      return 100;
    case 'deg':
      return 360;
    case 'grad':
      return 400;
    case 'turn':
      return 1;
    case 'rad':
      return TWO_PI;
  }
}

export function getConicDragStep(unit: ConicStopUnit, shiftKey = false): number {
  switch (unit) {
    case '%':
      return shiftKey ? 5 : 1;
    case 'deg':
      return shiftKey ? 15 : 1;
    case 'grad':
      return shiftKey ? 10 : 1;
    case 'turn':
      return shiftKey ? 0.05 : 0.01;
    case 'rad':
      return shiftKey ? 0.1 : 0.01;
  }
}

export function getConicInputStep(unit: ConicStopUnit): number {
  switch (unit) {
    case '%':
      return 1;
    case 'deg':
      return 1;
    case 'grad':
      return 1;
    case 'turn':
      return 0.01;
    case 'rad':
      return 0.05;
  }
}

export function createConicPosition(value: number, unit: ConicStopUnit): AnglePercentage {
  const normalized = normalizeZero(value);
  return unit === '%' ? percentage(normalized) : angle(normalized, unit);
}

/**
 * Wraps a finite angle into `[0, period)` without perturbing tiny positive values
 * already inside the normalized range.
 */
export function wrapAngleInUnit(value: number, unit: AngleUnit): number {
  const period = getConicUnitPeriod(unit);
  if (!Number.isFinite(value) || !Number.isFinite(period) || period <= 0) {
    return 0;
  }
  if (value === 0) {
    return 0;
  }
  if (value > 0 && value < period) {
    return value;
  }
  const remainder = value % period;
  if (remainder === 0) {
    return 0;
  }
  if (remainder > 0) {
    return remainder >= period ? 0 : remainder;
  }
  const wrapped = remainder + period;
  return wrapped >= period || wrapped === 0 ? 0 : wrapped;
}

/**
 * Converts a conic `<angle-percentage>` position to its relative percentage
 * where `1turn = 360deg = 400grad = 2π rad = 100%`.
 * Returns `null` for non-finite inputs or intermediate overflow.
 */
export function conicPositionToPercent(position: AnglePercentage): number | null {
  const converted = convertConicPositionUnit(position, '%');
  return converted === null ? null : normalizeZero(converted.value);
}

/**
 * Converts a conic `<angle-percentage>` position to degrees where `100% = 360deg`.
 * Returns `null` for non-finite inputs or intermediate overflow.
 */
export function conicPositionToDegrees(position: AnglePercentage): number | null {
  const converted = convertConicPositionUnit(position, 'deg');
  return converted === null ? null : normalizeZero(converted.value);
}

/**
 * Resolves a conic gradient's starting `from <angle>` (or omitted `0deg`) to
 * normalized degrees in `[0, 360)`. Returns `null` when non-finite.
 */
export function resolveConicStartAngleDegrees(angleValue: Angle | undefined): number | null {
  if (angleValue === undefined) {
    return 0;
  }
  const rawDeg = conicPositionToDegrees(angleValue);
  if (rawDeg === null) {
    return null;
  }
  return normalizeHue(rawDeg);
}

/**
 * Checks whether a conic `<angle-percentage>` stop lies within the editable
 * `[0%, 100%]` (`[0, 1turn]`) range in its native unit.
 * Exact `2 * Math.PI rad` is strictly in-range (`=== 100%`); `6.2832 rad` is out-of-range.
 */
export function isConicPositionInRange(position: AnglePercentage): boolean {
  if (!Number.isFinite(position.value)) {
    return false;
  }
  const period = getConicUnitPeriod(position.unit);
  return position.value >= 0 && position.value <= period;
}

/**
 * Checks whether a conic stop sits strictly on the `0%` (`0`) or `100%` (`1turn`) seam.
 */
export function getConicSeamSide(position: AnglePercentage): 'start' | 'end' | null {
  if (!Number.isFinite(position.value)) {
    return null;
  }
  if (position.value === 0) {
    return 'start';
  }
  const period = getConicUnitPeriod(position.unit);
  if (position.value === period) {
    return 'end';
  }
  if (position.unit === 'rad' && position.value <= TWO_PI && TWO_PI - position.value <= 1e-14) {
    return 'end';
  }
  return null;
}

/**
 * Snaps a conic value in its native unit to `step` and optionally clamps it to
 * `[0, period]`. Preserves exact `2 * Math.PI` when clamped to the upper `rad`
 * boundary so dragging a `rad` stop to 100% never rounds above `2π` and falls
 * out of range.
 */
export function snapConicUnitValue(
  rawValue: number,
  unit: ConicStopUnit,
  options?: {
    readonly clamp?: boolean;
    readonly wrap?: boolean;
    readonly shiftKey?: boolean;
    readonly step?: number;
  },
): number {
  const period = getConicUnitPeriod(unit);
  if (!Number.isFinite(rawValue)) {
    return 0;
  }
  const step = options?.step ?? getConicDragStep(unit, options?.shiftKey ?? false);

  if (options?.clamp === true) {
    if (rawValue <= 0) {
      return 0;
    }
    if (rawValue >= period) {
      return period;
    }
  }

  let snapped = rawValue;
  if (Number.isFinite(step) && step > 0) {
    const quotient = rawValue / step;
    if (Number.isFinite(quotient)) {
      const decimals = unit === 'turn' || unit === 'rad' ? 4 : 2;
      snapped = roundToDecimals(Math.round(quotient) * step, decimals);
    }
  }

  if (options?.wrap === true && unit !== '%') {
    return wrapAngleInUnit(snapped, unit);
  }
  if (options?.clamp === true) {
    if (snapped <= 0) {
      return 0;
    }
    if (snapped >= period) {
      return period;
    }
    // For `rad`, snapping near 2π (e.g. step 0.01 -> 6.28 vs 6.29) must never overshoot 2π
    if (unit === 'rad' && Math.abs(rawValue - period) < step * 0.5) {
      return period;
    }
    return normalizeZero(clampChannel(snapped, 0, period));
  }
  return normalizeZero(snapped);
}

/**
 * Converts a relative percentage `percent` into an `AnglePercentage` in `unit`.
 */
export function percentToConicPosition(
  percent: number,
  unit: ConicStopUnit,
  options?: {
    readonly clamp?: boolean;
    readonly snap?: boolean;
    readonly shiftKey?: boolean;
  },
): AnglePercentage | null {
  if (!Number.isFinite(percent)) {
    return null;
  }
  const clampedPct = options?.clamp === true ? clampChannel(percent, 0, 100) : percent;
  const period = getConicUnitPeriod(unit);

  let raw: number;
  if (clampedPct === 0) {
    raw = 0;
  } else if (clampedPct === 100) {
    raw = period;
  } else {
    raw = (clampedPct / 100) * period;
  }
  if (!Number.isFinite(raw)) {
    return null;
  }

  const finalValue =
    options?.snap === true
      ? snapConicUnitValue(raw, unit, {
          clamp: options.clamp,
          shiftKey: options.shiftKey,
        })
      : options?.clamp === true
        ? normalizeZero(clampChannel(raw, 0, period))
        : normalizeZero(raw);

  return createConicPosition(finalValue, unit);
}

/**
 * Converts relative degrees (where `360deg = 100%`) into an `AnglePercentage`
 * in `unit`, optionally clamping to `[0, period]` and snapping.
 */
export function degreesToConicPosition(
  degrees: number,
  unit: ConicStopUnit,
  options?: {
    readonly clamp?: boolean;
    readonly wrap?: boolean;
    readonly snap?: boolean;
    readonly shiftKey?: boolean;
  },
): AnglePercentage | null {
  if (!Number.isFinite(degrees)) {
    return null;
  }
  const period = getConicUnitPeriod(unit);
  let raw: number;
  if (options?.clamp === true) {
    if (degrees <= 0) {
      raw = 0;
    } else if (degrees >= 360) {
      raw = period;
    } else {
      raw = (degrees / 360) * period;
    }
  } else {
    raw = (degrees / 360) * period;
  }
  if (!Number.isFinite(raw)) {
    return null;
  }

  const finalValue =
    options?.snap === true
      ? snapConicUnitValue(raw, unit, {
          clamp: options.clamp,
          wrap: options.wrap,
          shiftKey: options.shiftKey,
        })
      : options?.wrap === true && unit !== '%'
        ? wrapAngleInUnit(raw, unit)
        : options?.clamp === true
          ? normalizeZero(clampChannel(raw, 0, period))
          : normalizeZero(raw);

  return createConicPosition(finalValue, unit);
}

function greatestCommonDivisor(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

/**
 * Explicitly converts a conic stop position to `nextUnit` while preserving full
 * IEEE-754 floating-point precision (no display rounding or drag snapping).
 *
 * Precision and range-invariant guarantees:
 * - Tiny values (e.g. `0.001% -> 0.00001turn`), near-full-turn values
 *   (`99.999% -> 0.99999turn`, `359.999deg -> 0.9999972222...turn`), and
 *   out-of-range values (`100.001% -> 1.00001turn`, `-0.001% -> -0.00001turn`)
 *   preserve their exact sign, position, and in-range/out-of-range classification.
 * - Rational-to-rational unit conversions use reduced exact integer ratios
 *   with overflow-safe fallback order.
 * - Exact full-turn (`±1turn`) and half-turn (`±0.5turn`) landmarks remain exact
 *   across all units including `rad` (`±2π`, `±π`).
 */
export function convertConicPositionUnit(
  position: AnglePercentage,
  nextUnit: ConicStopUnit,
): AnglePercentage | null {
  if (!Number.isFinite(position.value)) {
    return null;
  }
  if (position.unit === nextUnit) {
    return position;
  }
  if (position.value === 0) {
    return createConicPosition(0, nextUnit);
  }

  const srcPeriod = getConicUnitPeriod(position.unit);
  const dstPeriod = getConicUnitPeriod(nextUnit);
  const wasInRange = isConicPositionInRange(position);

  // Exact full-turn / half-turn preservation across units (especially for `rad`)
  if (position.value === srcPeriod) {
    return createConicPosition(dstPeriod, nextUnit);
  }
  if (position.value === -srcPeriod) {
    return createConicPosition(-dstPeriod, nextUnit);
  }
  if (position.value === srcPeriod / 2) {
    return createConicPosition(dstPeriod / 2, nextUnit);
  }
  if (position.value === -srcPeriod / 2) {
    return createConicPosition(-dstPeriod / 2, nextUnit);
  }

  let raw: number;
  if (position.unit !== 'rad' && nextUnit !== 'rad') {
    const srcScale = RATIONAL_CONIC_SCALE[position.unit];
    const dstScale = RATIONAL_CONIC_SCALE[nextUnit];
    const divisor = greatestCommonDivisor(srcScale, dstScale);
    const num = srcScale / divisor;
    const den = dstScale / divisor;
    if (den === 1) {
      raw = position.value * num;
    } else if (num === 1) {
      raw = position.value / den;
    } else {
      const product = position.value * num;
      raw = Number.isFinite(product) ? product / den : (position.value / den) * num;
    }
  } else if (nextUnit === 'rad') {
    const product = position.value * TWO_PI;
    raw = Number.isFinite(product) ? product / srcPeriod : (position.value / srcPeriod) * TWO_PI;
  } else {
    const product = position.value * dstPeriod;
    raw = Number.isFinite(product) ? product / TWO_PI : (position.value / TWO_PI) * dstPeriod;
  }

  if (!Number.isFinite(raw)) {
    return null;
  }

  const bounded = wasInRange ? Math.min(dstPeriod, Math.max(0, raw)) : raw;
  return createConicPosition(normalizeZero(bounded), nextUnit);
}

/**
 * Explicitly converts a conic `from <angle>` to `nextUnit` with full floating-point
 * precision (no decimal rounding). Only angles that were already normalized in
 * `[0, srcPeriod)` are guarded against floating-point edge wrap into `[0, nextPeriod)`;
 * unnormalized angles (negative or `>= 1turn`) preserve their converted values verbatim.
 */
export function convertConicAngleUnit(current: Angle, nextUnit: AngleUnit): Angle | null {
  if (!Number.isFinite(current.value)) {
    return null;
  }
  if (current.unit === nextUnit) {
    return current;
  }
  const srcPeriod = getConicUnitPeriod(current.unit);
  const wasNormalized = current.value >= 0 && current.value < srcPeriod;
  const converted = convertConicPositionUnit(current, nextUnit);
  if (converted === null || converted.unit === '%') {
    return null;
  }
  if (wasNormalized) {
    return angle(wrapAngleInUnit(converted.value, nextUnit), nextUnit);
  }
  return converted;
}

/**
 * Compares two conic `<angle-percentage>` positions consistently across all 5 units.
 * Rational units (`%`, `deg`, `grad`, `turn`) use exact integer scaling with pure
 * relative tolerance so equivalent mixed-unit hard stops compare strictly equal (`0`)
 * while tiny nonzero values (e.g. `0.001%` vs `0turn`) remain strictly distinct.
 */
export function compareConicPositions(a: AnglePercentage, b: AnglePercentage): -1 | 0 | 1 | null {
  if (!Number.isFinite(a.value) || !Number.isFinite(b.value)) {
    return null;
  }
  if (a.unit === b.unit) {
    if (a.value < b.value) {
      return -1;
    }
    if (a.value > b.value) {
      return 1;
    }
    return 0;
  }

  if (a.unit !== 'rad' && b.unit !== 'rad') {
    const scaledA = a.value * RATIONAL_CONIC_SCALE[a.unit];
    const scaledB = b.value * RATIONAL_CONIC_SCALE[b.unit];
    if (Number.isFinite(scaledA) && Number.isFinite(scaledB)) {
      const diff = scaledA - scaledB;
      const scaleTol = Math.max(Math.abs(scaledA), Math.abs(scaledB)) * 1e-12;
      if (Math.abs(diff) <= scaleTol) {
        return 0;
      }
      return diff < 0 ? -1 : 1;
    }
  }

  const pctA = conicPositionToPercent(a);
  const pctB = conicPositionToPercent(b);
  if (pctA === null || pctB === null) {
    return null;
  }
  const diff = pctA - pctB;
  const tol = Math.max(Math.abs(pctA), Math.abs(pctB)) * 1e-10;
  if (Math.abs(diff) <= tol) {
    return 0;
  }
  return diff < 0 ? -1 : 1;
}

export function formatConicNumber(value: number, maxDecimals = 4): string {
  if (!Number.isFinite(value)) {
    return String(value);
  }
  const rounded = roundToDecimals(value, maxDecimals);
  return String(rounded);
}

export function formatStopPositionText(position: StopPosition | undefined): string {
  if (position === undefined) {
    return 'auto';
  }
  if (!Number.isFinite(position.value)) {
    return `${position.value}${position.unit}`;
  }
  return `${formatConicNumber(position.value, 4)}${position.unit}`;
}

// ============================================================================
// Kind-Switch Incompatible Stop / Hint Inspection
// ============================================================================

export type IncompatibleStopSwitchAction = 'convert-to-percent' | 'omit-position' | 'remove-hint';

export interface IncompatibleStopSwitchItem {
  readonly stopId: string;
  readonly stopIndex: number;
  readonly colorStopIndex: number | null;
  readonly stopKind: 'color' | 'hint';
  readonly beforeText: string;
  readonly action: IncompatibleStopSwitchAction;
  readonly afterText: string;
  readonly detail: string;
}

export interface KindSwitchCompatibilityPlan {
  readonly compatible: boolean;
  readonly expectedGradient: Gradient;
  readonly sourceKind: GradientKind;
  readonly targetKind: GradientKind;
  readonly recommendedStrategy: 'convert-angle' | 'drop' | null;
  readonly hasOverflowConversion: boolean;
  readonly items: readonly IncompatibleStopSwitchItem[];
  readonly summary: string;
}

function getKindDisplayName(kind: GradientKind): string {
  switch (kind) {
    case 'linear':
      return 'Linear';
    case 'radial':
      return 'Radial';
    case 'conic':
      return 'Conic';
  }
}

/**
 * Inspects every `ColorStop` and `ColorHint` in `gradient.stops` for compatibility
 * with `targetKind` without mutating the model. Never short-circuits on the first
 * incompatible stop so confirmation dialogs list every affected item completely.
 */
export function inspectKindSwitchCompatibility(
  gradient: Gradient,
  targetKind: GradientKind,
): KindSwitchCompatibilityPlan {
  if (gradient.kind === targetKind) {
    return {
      compatible: true,
      expectedGradient: gradient,
      sourceKind: gradient.kind,
      targetKind,
      recommendedStrategy: null,
      hasOverflowConversion: false,
      items: [],
      summary: '',
    };
  }

  const items: IncompatibleStopSwitchItem[] = [];
  let colorCounter = 0;
  let hasOverflowConversion = false;

  for (let i = 0; i < gradient.stops.length; i += 1) {
    const stop = gradient.stops[i];
    const colorStopIndex = stop.kind === 'color' ? ++colorCounter : null;
    if (stop.position === undefined) {
      continue;
    }

    if (targetKind === 'conic') {
      if (isAnglePercentage(stop.position)) {
        continue;
      }
      const beforeText = formatStopPositionText(stop.position);
      if (stop.kind === 'hint') {
        items.push({
          stopId: stop.id,
          stopIndex: i,
          colorStopIndex: null,
          stopKind: 'hint',
          beforeText,
          action: 'remove-hint',
          afterText: '削除',
          detail: `Color Hint (${stop.id}): ${beforeText} → 削除`,
        });
      } else {
        items.push({
          stopId: stop.id,
          stopIndex: i,
          colorStopIndex,
          stopKind: 'color',
          beforeText,
          action: 'omit-position',
          afterText: 'auto（位置省略）',
          detail: `ストップ ${colorStopIndex} (${stop.id}): ${beforeText} → 位置省略 (auto)`,
        });
      }
      continue;
    }

    // targetKind is 'linear' or 'radial'
    if (isLengthPercentage(stop.position)) {
      continue;
    }

    const beforeText = formatStopPositionText(stop.position);
    if (isAngle(stop.position)) {
      const convertedPct = conicPositionToPercent(stop.position);
      if (convertedPct !== null) {
        const afterText = `${formatConicNumber(convertedPct, 4)}%`;
        items.push({
          stopId: stop.id,
          stopIndex: i,
          colorStopIndex,
          stopKind: stop.kind,
          beforeText,
          action: 'convert-to-percent',
          afterText,
          detail:
            stop.kind === 'hint'
              ? `Color Hint (${stop.id}): ${beforeText} → ${afterText}`
              : `ストップ ${colorStopIndex} (${stop.id}): ${beforeText} → ${afterText}`,
        });
      } else {
        hasOverflowConversion = true;
        items.push({
          stopId: stop.id,
          stopIndex: i,
          colorStopIndex,
          stopKind: stop.kind,
          beforeText,
          action: stop.kind === 'hint' ? 'remove-hint' : 'omit-position',
          afterText: stop.kind === 'hint' ? '削除' : 'auto（位置省略）',
          detail:
            stop.kind === 'hint'
              ? `Color Hint (${stop.id}): ${beforeText} → 換算不可のため削除`
              : `ストップ ${colorStopIndex} (${stop.id}): ${beforeText} → 換算不可のため位置省略 (auto)`,
        });
      }
    }
  }

  if (items.length === 0) {
    return {
      compatible: true,
      expectedGradient: gradient,
      sourceKind: gradient.kind,
      targetKind,
      recommendedStrategy: null,
      hasOverflowConversion: false,
      items: [],
      summary: '',
    };
  }

  const targetName = getKindDisplayName(targetKind);
  if (targetKind === 'conic') {
    const omittedCount = items.filter((item) => item.action === 'omit-position').length;
    const removedHintCount = items.filter((item) => item.action === 'remove-hint').length;
    const parts: string[] = [];
    if (omittedCount > 0) {
      parts.push(`Color Stop ${omittedCount} 件の位置指定を省略 (auto)`);
    }
    if (removedHintCount > 0) {
      parts.push(`Color Hint ${removedHintCount} 件を削除`);
    }
    return {
      compatible: false,
      expectedGradient: gradient,
      sourceKind: gradient.kind,
      targetKind,
      recommendedStrategy: 'drop',
      hasOverflowConversion: false,
      items,
      summary: `長さ単位は Conic の角度へ一意に換算できないため、切り替えると ${parts.join('・')} します。`,
    };
  }

  const recommendedStrategy = hasOverflowConversion ? 'drop' : 'convert-angle';
  const finalItems: readonly IncompatibleStopSwitchItem[] = hasOverflowConversion
    ? items.map((item) => {
        if (item.action !== 'convert-to-percent') {
          return item;
        }
        const action: IncompatibleStopSwitchAction =
          item.stopKind === 'hint' ? 'remove-hint' : 'omit-position';
        const afterText = item.stopKind === 'hint' ? '削除' : 'auto（位置省略）';
        const detail =
          item.stopKind === 'hint'
            ? `Color Hint (${item.stopId}): ${item.beforeText} → 削除`
            : `ストップ ${item.colorStopIndex} (${item.stopId}): ${item.beforeText} → 位置省略 (auto)`;
        return {
          ...item,
          action,
          afterText,
          detail,
        };
      })
    : items;
  const summary = hasOverflowConversion
    ? `角度単位の % 換算時にオーバーフローする項目があるため、切り替えるとすべての非互換角度指定について位置省略 (auto)・Color Hint 削除が適用されます。`
    : `角度単位は ${targetName} でそのまま使用できないため、1turn = 100% として % に換算して切り替えます。`;

  return {
    compatible: false,
    expectedGradient: gradient,
    sourceKind: gradient.kind,
    targetKind,
    recommendedStrategy,
    hasOverflowConversion,
    items: finalItems,
    summary,
  };
}

// ============================================================================
// Conic Geometry, Handle Placement, Post-Clamp Collision Detection & Fallback
// ============================================================================

export type ConicGeometryFailureReason = 'invalid-box' | 'non-finite' | 'unsupported-unit';

export interface UnresolvedConicGeometry {
  readonly calculable: false;
  readonly reason: ConicGeometryFailureReason;
  readonly unsupportedUnits: readonly string[];
}

export interface ResolvedConicGeometry {
  readonly calculable: true;
  readonly startAngleDegrees: number;
  readonly startAngleUnit: AngleUnit;
  readonly isStartAngleOmitted: boolean;
  readonly positionX: ResolvedPositionAxis;
  readonly positionY: ResolvedPositionAxis;
  /** Center coordinate in stage coordinate space */
  readonly center: Point2D;
  /** Center coordinate relative to preview box top-left */
  readonly localCenter: Point2D;
  readonly isCenterOutsidePreview: boolean;
  readonly isCenterOutsideStage: boolean;
  readonly isStageTooNarrow: boolean;
  readonly canDragCenter: boolean;
  readonly canDragStartAngle: boolean;
  readonly canEditStopsOnCanvas: boolean;
}

export type ConicGeometryResult = ResolvedConicGeometry | UnresolvedConicGeometry;

/**
 * Returns the CSS conic direction unit vector for `degrees` where `0deg` points
 * straight up (12 o'clock) and angles increase clockwise.
 */
export function conicAngleUnitVector(degrees: number): Point2D {
  const rad = (degrees * Math.PI) / 180;
  return {
    x: normalizeZero(Math.sin(rad)),
    y: normalizeZero(-Math.cos(rad)),
  };
}

export function pointOnConicRay(center: Point2D, degrees: number, radius: number): Point2D {
  const u = conicAngleUnitVector(degrees);
  return {
    x: normalizeZero(center.x + u.x * radius),
    y: normalizeZero(center.y + u.y * radius),
  };
}

/**
 * Computes the Conic Interactive Canvas geometry for `gradient` against `boxRect`
 * inside `(stageWidth, stageHeight)`. Pure and non-mutating: omitted `angle` and
 * `position` resolve to effective `0deg` and `50% 50%` without rewriting the model.
 */
export function computeConicGeometry(
  gradient: ConicGradient,
  boxRect: Rect2D,
  stageWidth: number,
  stageHeight: number,
): ConicGeometryResult {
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
      unsupportedUnits: [],
    };
  }

  const startAngleDegrees = resolveConicStartAngleDegrees(gradient.angle);
  if (startAngleDegrees === null) {
    return {
      calculable: false,
      reason: 'non-finite',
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
      unsupportedUnits: [],
    };
  }

  const isCenterOutsidePreview =
    localCenter.x < 0 ||
    localCenter.x > boxRect.width ||
    localCenter.y < 0 ||
    localCenter.y > boxRect.height;
  const isCenterOutsideStage =
    center.x < 0 || center.x > stageWidth || center.y < 0 || center.y > stageHeight;
  const isStageTooNarrow =
    stageWidth < CONIC_MIN_INTERACTIVE_STAGE_SIZE || stageHeight < CONIC_MIN_INTERACTIVE_STAGE_SIZE;

  const canInteractWheel = !isCenterOutsideStage && !isStageTooNarrow;
  const canDragCenter =
    canInteractWheel && positionX.canEditPercentDirectly && positionY.canEditPercentDirectly;

  return {
    calculable: true,
    startAngleDegrees,
    startAngleUnit: gradient.angle?.unit ?? 'deg',
    isStartAngleOmitted: gradient.angle === undefined,
    positionX,
    positionY,
    center,
    localCenter,
    isCenterOutsidePreview,
    isCenterOutsideStage,
    isStageTooNarrow,
    canDragCenter,
    canDragStartAngle: canInteractWheel,
    canEditStopsOnCanvas: canInteractWheel,
  };
}

export interface ConicCenterHandleLayout {
  readonly point: Point2D;
  readonly isClamped: boolean;
  readonly hasCollision: boolean;
  readonly canDragOnCanvas: boolean;
}

export interface ConicStartAngleHandleLayout {
  readonly angleDegrees: number;
  readonly radius: number;
  readonly truePoint: Point2D;
  readonly handlePoint: Point2D;
  readonly isClamped: boolean;
  readonly hasCollision: boolean;
  readonly canDragOnCanvas: boolean;
}

export interface ConicStopHandleLayout {
  readonly id: string;
  readonly index: number;
  readonly position: AnglePercentage;
  readonly relativePercent: number;
  readonly relativeDegrees: number;
  readonly trueAngleDeg: number;
  readonly seamSide: 'start' | 'end' | null;
  readonly radius: number;
  /** Exact anchor point on the nominal stop ring */
  readonly anchorPoint: Point2D;
  /** Rendered handle center in stage space (after radial separation & ray clamping) */
  readonly handlePoint: Point2D;
  readonly hasRadialOffset: boolean;
  readonly isSelected: boolean;
  readonly isClamped: boolean;
  readonly hasCollision: boolean;
  readonly canDragOnCanvas: boolean;
}

export interface ConicOutOfRangeStopInfo {
  readonly id: string;
  readonly index: number;
  readonly position: AnglePercentage;
  readonly relativePercent: number;
  readonly side: 'below' | 'above';
  readonly displayText: string;
  readonly isSelected: boolean;
}

export interface ConicOmittedStopInfo {
  readonly id: string;
  readonly index: number;
  readonly isSelected: boolean;
}

export interface ConicHandleLayout {
  readonly metrics: ConicHandleMetrics;
  readonly startAngleRadius: number;
  readonly zeroSeamRadius: number;
  readonly nominalStopRadius: number;
  readonly fullSeamRadius: number;
  readonly centerHandle: ConicCenterHandleLayout;
  readonly startAngleHandle: ConicStartAngleHandleLayout;
  /** Paint-ordered stop handles (unselected first, selected last on top) */
  readonly stopHandles: readonly ConicStopHandleLayout[];
  /** Stops outside `[0%, 100%]` — never plotted on the circle, editable in StopList only */
  readonly outOfRangeStops: readonly ConicOutOfRangeStopInfo[];
  /** Stops with omitted `position` — never implicitly materialized on Canvas */
  readonly omittedStops: readonly ConicOmittedStopInfo[];
  readonly hasStartAngleCollision: boolean;
  readonly hasUnresolvableStopCollision: boolean;
  readonly hasAnyCollision: boolean;
  readonly collidingStopIds: readonly string[];
  readonly hasPostClampOverlap: boolean;
  readonly canTapRingToAdd: boolean;
}

function pointDistance(a: Point2D, b: Point2D): number {
  const distance = Math.hypot(a.x - b.x, a.y - b.y);
  return Number.isFinite(distance) ? distance : Number.POSITIVE_INFINITY;
}

function clampToRange(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return normalizeZero(min);
  }
  return normalizeZero(Math.min(max, Math.max(min, value)));
}

/**
 * Computes the maximum non-negative ray parameter `t` from `origin` along unit
 * vector `u` that stays inside the padded stage box `[minX, maxX] × [minY, maxY]`.
 */
export function maxRayDistanceToBox(
  origin: Point2D,
  u: Point2D,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
): number {
  if (
    origin.x < minX - 1e-6 ||
    origin.x > maxX + 1e-6 ||
    origin.y < minY - 1e-6 ||
    origin.y > maxY + 1e-6
  ) {
    return 0;
  }
  let tMax = Number.POSITIVE_INFINITY;
  if (u.x > 1e-12) {
    tMax = Math.min(tMax, (maxX - origin.x) / u.x);
  } else if (u.x < -1e-12) {
    tMax = Math.min(tMax, (minX - origin.x) / u.x);
  }
  if (u.y > 1e-12) {
    tMax = Math.min(tMax, (maxY - origin.y) / u.y);
  } else if (u.y < -1e-12) {
    tMax = Math.min(tMax, (minY - origin.y) / u.y);
  }
  return Number.isFinite(tMax) ? Math.max(0, tMax) : 0;
}

function rayClampPoint(
  origin: Point2D,
  degrees: number,
  desiredRadius: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
): {
  readonly truePoint: Point2D;
  readonly handlePoint: Point2D;
  readonly appliedRadius: number;
  readonly isClamped: boolean;
} {
  const u = conicAngleUnitVector(degrees);
  const truePoint: Point2D = {
    x: normalizeZero(origin.x + u.x * desiredRadius),
    y: normalizeZero(origin.y + u.y * desiredRadius),
  };
  const tMax = maxRayDistanceToBox(origin, u, minX, maxX, minY, maxY);
  const appliedRadius = Math.min(desiredRadius, tMax);
  const handlePoint: Point2D = {
    x: clampToRange(origin.x + u.x * appliedRadius, minX, maxX),
    y: clampToRange(origin.y + u.y * appliedRadius, minY, maxY),
  };
  const isClamped =
    desiredRadius - appliedRadius > 0.5 || pointDistance(truePoint, handlePoint) > 0.5;
  return { truePoint, handlePoint, appliedRadius, isClamped };
}

/**
 * Computes exact rendered positions for Center, Start Angle, and Stop handles:
 * - Separates 0% (inner tier) and 100% (outer tier) radially along their true angle.
 * - Radially separates same-position and angularly crowded stops along their exact
 *   true angle ray without altering angles.
 * - Clamps handles along their ray into the padded stage box.
 * - Performs FULL post-clamp pairwise actual-coordinate collision detection across
 *   ALL handles (`center`, `startAngle`, and every `stopHandle`). Any handle whose
 *   actual hit circle overlaps another (`dist < 2 * hitRadius`) is flagged with
 *   `hasCollision: true, canDragOnCanvas: false` so Canvas avoids mis-taps and falls
 *   back cleanly to Inspector / StopList.
 */
export function computeConicHandleLayout(
  geometry: ResolvedConicGeometry,
  previewRect: Rect2D,
  stageWidth: number,
  stageHeight: number,
  colorStops: readonly ColorStop[],
  selectedStopId: string | null,
  options?: { readonly coarsePointer?: boolean },
): ConicHandleLayout {
  const metrics = getConicHandleMetrics(options?.coarsePointer ?? false);
  const safeStageW = Number.isFinite(stageWidth) && stageWidth > 0 ? stageWidth : 0;
  const safeStageH = Number.isFinite(stageHeight) && stageHeight > 0 ? stageHeight : 0;
  const minX = Math.min(metrics.stagePadding, safeStageW / 2);
  const maxX = Math.max(minX, safeStageW - metrics.stagePadding);
  const minY = Math.min(metrics.stagePadding, safeStageH / 2);
  const maxY = Math.max(minY, safeStageH - metrics.stagePadding);

  const centerClampedX = clampToRange(geometry.center.x, minX, maxX);
  const centerClampedY = clampToRange(geometry.center.y, minY, maxY);
  const centerPoint: Point2D = { x: centerClampedX, y: centerClampedY };
  const centerIsClamped =
    Math.abs(centerClampedX - geometry.center.x) > 0.5 ||
    Math.abs(centerClampedY - geometry.center.y) > 0.5;

  // Compute concentric ring radii that comfortably fit large viewports while
  // respecting minimum disjoint tier spacing (`preferredStep > 2 * hitRadius`).
  const maxHalfStage = Math.max(0, Math.min(safeStageW, safeStageH) / 2 - metrics.stagePadding);
  const boxHalfMin = Math.min(previewRect.width, previewRect.height) / 2;

  const startAngleRadius = metrics.preferredStep;
  const minZeroSeamRadius = startAngleRadius + metrics.preferredStep;
  const minFullSeamRadius = minZeroSeamRadius + metrics.preferredStep;
  const minNominalRadius = (minZeroSeamRadius + minFullSeamRadius) / 2;

  // On larger desktop stages, expand the nominal ring gently to align visually
  // with the preview box while keeping the outer 100% seam inside the stage.
  const desiredNominal = Math.max(minNominalRadius, boxHalfMin * 0.88);
  const maxSafeNominal = Math.max(minNominalRadius, maxHalfStage - metrics.preferredStep / 2);
  const nominalStopRadius = normalizeZero(Math.min(desiredNominal, maxSafeNominal));
  const zeroSeamRadius = normalizeZero(nominalStopRadius - metrics.preferredStep / 2);
  const fullSeamRadius = normalizeZero(nominalStopRadius + metrics.preferredStep / 2);

  // Place Start Angle handle along `startAngleDegrees` on the inner ring, then ray-clamp
  const startRayOrigin = geometry.center;
  const startClamped = rayClampPoint(
    startRayOrigin,
    geometry.startAngleDegrees,
    startAngleRadius,
    minX,
    maxX,
    minY,
    maxY,
  );

  const outOfRangeStops: ConicOutOfRangeStopInfo[] = [];
  const omittedStops: ConicOmittedStopInfo[] = [];

  interface PendingStopPlacement {
    readonly id: string;
    readonly index: number;
    readonly position: AnglePercentage;
    readonly relativePercent: number;
    readonly relativeDegrees: number;
    readonly trueAngleDeg: number;
    readonly seamSide: 'start' | 'end' | null;
    readonly isSelected: boolean;
    readonly desiredBaseRadius: number;
  }

  const pendingStops: PendingStopPlacement[] = [];
  for (let i = 0; i < colorStops.length; i += 1) {
    const stop = colorStops[i];
    const isSelected = stop.id === selectedStopId;
    if (stop.position === undefined) {
      omittedStops.push({ id: stop.id, index: i, isSelected });
      continue;
    }
    if (!isAnglePercentage(stop.position)) {
      continue;
    }
    const relPct = conicPositionToPercent(stop.position);
    const relDeg = conicPositionToDegrees(stop.position);
    if (relPct === null || relDeg === null) {
      continue;
    }

    if (!isConicPositionInRange(stop.position)) {
      outOfRangeStops.push({
        id: stop.id,
        index: i,
        position: stop.position,
        relativePercent: relPct,
        side: stop.position.value < 0 ? 'below' : 'above',
        displayText: formatStopPositionText(stop.position),
        isSelected,
      });
      continue;
    }

    const seamSide = getConicSeamSide(stop.position);
    const trueAngleDeg = normalizeHue(geometry.startAngleDegrees + relDeg);
    const desiredBaseRadius =
      seamSide === 'start'
        ? zeroSeamRadius
        : seamSide === 'end'
          ? fullSeamRadius
          : nominalStopRadius;

    pendingStops.push({
      id: stop.id,
      index: i,
      position: stop.position,
      relativePercent: relPct,
      relativeDegrees: relDeg,
      trueAngleDeg,
      seamSide,
      isSelected,
      desiredBaseRadius,
    });
  }

  // Place in-range stops sequentially along their exact true ray, attempting
  // radial tier separation whenever a candidate collides with center, start angle,
  // or any previously placed stop.
  interface PlacedStop {
    readonly spec: PendingStopPlacement;
    readonly radius: number;
    readonly anchorPoint: Point2D;
    readonly handlePoint: Point2D;
    readonly hasRadialOffset: boolean;
    readonly isClamped: boolean;
  }

  const placedStops: PlacedStop[] = [];
  const collisionThreshold = metrics.minSeparation - 1e-6;

  const fixedObstacles: readonly Point2D[] = [centerPoint, startClamped.handlePoint];

  if (geometry.canEditStopsOnCanvas) {
    for (const spec of pendingStops) {
      const u = conicAngleUnitVector(spec.trueAngleDeg);
      const tMax = maxRayDistanceToBox(geometry.center, u, minX, maxX, minY, maxY);

      const fitsWithoutCollision = (candidateRadius: number): Point2D | null => {
        if (candidateRadius < metrics.minSeparation || candidateRadius > tMax + 1e-6) {
          return null;
        }
        const clamped = rayClampPoint(
          geometry.center,
          spec.trueAngleDeg,
          candidateRadius,
          minX,
          maxX,
          minY,
          maxY,
        );
        for (const obstacle of fixedObstacles) {
          if (pointDistance(clamped.handlePoint, obstacle) < collisionThreshold) {
            return null;
          }
        }
        for (const existing of placedStops) {
          if (pointDistance(clamped.handlePoint, existing.handlePoint) < collisionThreshold) {
            return null;
          }
        }
        return clamped.handlePoint;
      };

      // Build radial candidate list along the exact true ray
      const candidateRadii: number[] = [spec.desiredBaseRadius];
      const maxSteps = Math.max(
        4,
        Math.ceil(Math.max(safeStageW, safeStageH) / metrics.preferredStep),
      );
      for (let k = 1; k <= maxSteps; k += 1) {
        const step = k * metrics.preferredStep;
        if (spec.seamSide === 'end') {
          candidateRadii.push(spec.desiredBaseRadius + step, spec.desiredBaseRadius - step);
        } else if (spec.seamSide === 'start') {
          candidateRadii.push(spec.desiredBaseRadius - step, spec.desiredBaseRadius + step);
        } else {
          candidateRadii.push(spec.desiredBaseRadius + step, spec.desiredBaseRadius - step);
        }
      }

      let chosenRadius = spec.desiredBaseRadius;
      let chosenPoint: Point2D | null = null;
      for (const candidate of candidateRadii) {
        const pt = fitsWithoutCollision(candidate);
        if (pt !== null) {
          chosenRadius = candidate;
          chosenPoint = pt;
          break;
        }
      }

      const finalClamped = rayClampPoint(
        geometry.center,
        spec.trueAngleDeg,
        chosenRadius,
        minX,
        maxX,
        minY,
        maxY,
      );
      const anchorPoint = pointOnConicRay(geometry.center, spec.trueAngleDeg, nominalStopRadius);
      const handlePoint = chosenPoint ?? finalClamped.handlePoint;

      placedStops.push({
        spec,
        radius: finalClamped.appliedRadius,
        anchorPoint,
        handlePoint,
        hasRadialOffset: Math.abs(finalClamped.appliedRadius - nominalStopRadius) > 1,
        isClamped: chosenPoint === null && finalClamped.isClamped,
      });
    }
  }

  // ========================================================================
  // POST-CLAMP FULL PAIRWISE COLLISION DETECTION (Actual Final Coordinates)
  // ========================================================================
  let centerHasCollision = false;
  let startAngleHasCollision = false;
  let hasPostClampOverlap = false;
  const collidingStopIdSet = new Set<string>();

  if (!geometry.isCenterOutsideStage && !geometry.isStageTooNarrow) {
    // 1. Center <-> Start Angle
    if (pointDistance(centerPoint, startClamped.handlePoint) < collisionThreshold) {
      centerHasCollision = true;
      startAngleHasCollision = true;
      hasPostClampOverlap = true;
    }

    // 2. Every Stop <-> Center and Every Stop <-> Start Angle
    for (const placed of placedStops) {
      const distCenter = pointDistance(placed.handlePoint, centerPoint);
      const distStart = pointDistance(placed.handlePoint, startClamped.handlePoint);
      if (distCenter < collisionThreshold) {
        centerHasCollision = true;
        collidingStopIdSet.add(placed.spec.id);
        hasPostClampOverlap = true;
      }
      if (distStart < collisionThreshold) {
        startAngleHasCollision = true;
        collidingStopIdSet.add(placed.spec.id);
        hasPostClampOverlap = true;
      }
    }

    // 3. Every Stop <-> Every Other Stop
    for (let i = 0; i < placedStops.length; i += 1) {
      for (let j = i + 1; j < placedStops.length; j += 1) {
        if (
          pointDistance(placedStops[i].handlePoint, placedStops[j].handlePoint) < collisionThreshold
        ) {
          collidingStopIdSet.add(placedStops[i].spec.id);
          collidingStopIdSet.add(placedStops[j].spec.id);
          if (placedStops[i].isClamped || placedStops[j].isClamped) {
            hasPostClampOverlap = true;
          }
        }
      }
    }
  }

  const rawStopHandles: ConicStopHandleLayout[] = placedStops.map((placed) => {
    const hasCollision = collidingStopIdSet.has(placed.spec.id);
    return {
      id: placed.spec.id,
      index: placed.spec.index,
      position: placed.spec.position,
      relativePercent: placed.spec.relativePercent,
      relativeDegrees: placed.spec.relativeDegrees,
      trueAngleDeg: placed.spec.trueAngleDeg,
      seamSide: placed.spec.seamSide,
      radius: placed.radius,
      anchorPoint: placed.anchorPoint,
      handlePoint: placed.handlePoint,
      hasRadialOffset: placed.hasRadialOffset,
      isSelected: placed.spec.isSelected,
      isClamped: placed.isClamped,
      hasCollision,
      canDragOnCanvas: geometry.canEditStopsOnCanvas && !hasCollision,
    };
  });

  // Paint non-selected stops first, selected stop last on top
  const stopHandles: ConicStopHandleLayout[] = [
    ...rawStopHandles.filter((item) => !item.isSelected),
    ...rawStopHandles.filter((item) => item.isSelected),
  ];

  const centerHandle: ConicCenterHandleLayout = {
    point: centerPoint,
    isClamped: centerIsClamped,
    hasCollision: centerHasCollision,
    canDragOnCanvas: geometry.canDragCenter && !centerHasCollision,
  };

  const startAngleHandle: ConicStartAngleHandleLayout = {
    angleDegrees: geometry.startAngleDegrees,
    radius: startClamped.appliedRadius,
    truePoint: startClamped.truePoint,
    handlePoint: startClamped.handlePoint,
    isClamped: startClamped.isClamped,
    hasCollision: startAngleHasCollision,
    canDragOnCanvas: geometry.canDragStartAngle && !startAngleHasCollision,
  };

  const hasUnresolvableStopCollision = collidingStopIdSet.size > 0;
  const hasAnyCollision =
    centerHasCollision || startAngleHasCollision || hasUnresolvableStopCollision;

  return {
    metrics,
    startAngleRadius,
    zeroSeamRadius,
    nominalStopRadius,
    fullSeamRadius,
    centerHandle,
    startAngleHandle,
    stopHandles,
    outOfRangeStops,
    omittedStops,
    hasStartAngleCollision: startAngleHasCollision,
    hasUnresolvableStopCollision,
    hasAnyCollision,
    collidingStopIds: [...collidingStopIdSet],
    hasPostClampOverlap,
    canTapRingToAdd: geometry.canEditStopsOnCanvas && nominalStopRadius > metrics.hitRadius + 8,
  };
}

// ============================================================================
// Continuous Unwrapped Angle Tracking & Seam Clamping
// ============================================================================

/**
 * Computes the shortest signed angular difference from `prevDeg` to `nextDeg`
 * in `[-180, 180)`.
 */
export function shortestSignedAngleDelta(prevDeg: number, nextDeg: number): number {
  const diff = ((((nextDeg - prevDeg + 540) % 360) + 360) % 360) - 180;
  return normalizeZero(diff);
}

export interface ConicStopDragTracker {
  readonly center: Point2D;
  readonly unit: ConicStopUnit;
  readonly startRelativeDegrees: number;
  lastPointerDegrees: number;
  unwrappedDegrees: number;
}

/**
 * Initializes a continuous angular drag tracker for an in-range conic Stop.
 * Anchoring to the initial pointer angle avoids jumps caused by radial offset
 * (`0%` / `100%` / stacked tiers) or off-center handle grabs.
 */
export function createConicStopDragTracker(
  startRelativeDegrees: number,
  unit: ConicStopUnit,
  center: Point2D,
  startPointerPoint: Point2D,
): ConicStopDragTracker {
  const safeStartDeg = clampChannel(
    Number.isFinite(startRelativeDegrees) ? startRelativeDegrees : 0,
    0,
    360,
  );
  const initialPointerDeg = computeAngleFromCenter(center, startPointerPoint, safeStartDeg);
  return {
    center,
    unit,
    startRelativeDegrees: safeStartDeg,
    lastPointerDegrees: initialPointerDeg,
    unwrappedDegrees: safeStartDeg,
  };
}

/**
 * Advances the continuous stop drag tracker and returns the clamped native-unit
 * `AnglePercentage` in `[0, 1turn]`. Never jumps across the 0deg / 360deg seam.
 */
export function advanceConicStopDrag(
  tracker: ConicStopDragTracker,
  pointerPoint: Point2D,
  shiftKey: boolean,
): AnglePercentage | null {
  if (
    !Number.isFinite(pointerPoint.x) ||
    !Number.isFinite(pointerPoint.y) ||
    !Number.isFinite(tracker.center.x) ||
    !Number.isFinite(tracker.center.y)
  ) {
    return null;
  }

  const dist = pointDistance(tracker.center, pointerPoint);
  if (dist < CONIC_CENTER_DEADZONE_PX) {
    return null;
  }

  const currentPointerDeg = computeAngleFromCenter(
    tracker.center,
    pointerPoint,
    tracker.lastPointerDegrees,
  );
  const delta = shortestSignedAngleDelta(tracker.lastPointerDegrees, currentPointerDeg);
  tracker.lastPointerDegrees = currentPointerDeg;
  tracker.unwrappedDegrees += delta;

  const clampedDeg = clampChannel(tracker.unwrappedDegrees, 0, 360);
  return degreesToConicPosition(clampedDeg, tracker.unit, {
    clamp: true,
    snap: true,
    shiftKey,
  });
}

export interface ConicStartAngleDragTracker {
  readonly center: Point2D;
  readonly unit: AngleUnit;
  readonly startAngleDegrees: number;
  lastPointerDegrees: number;
  accumulatedDeltaDegrees: number;
}

/**
 * Initializes a continuous 360deg periodic drag tracker for `from <angle>`.
 */
export function createConicStartAngleDragTracker(
  startAngleDegrees: number,
  unit: AngleUnit,
  center: Point2D,
  startPointerPoint: Point2D,
): ConicStartAngleDragTracker {
  const normalizedStart = normalizeHue(startAngleDegrees);
  const initialPointerDeg = computeAngleFromCenter(center, startPointerPoint, normalizedStart);
  return {
    center,
    unit,
    startAngleDegrees: normalizedStart,
    lastPointerDegrees: initialPointerDeg,
    accumulatedDeltaDegrees: 0,
  };
}

/**
 * Advances the start-angle rotation tracker and returns a wrapped `Angle` in the
 * original `AngleUnit` (`deg / rad / grad / turn`) without modifying any stops.
 */
export function advanceConicStartAngleDrag(
  tracker: ConicStartAngleDragTracker,
  pointerPoint: Point2D,
  shiftKey: boolean,
): Angle | null {
  if (
    !Number.isFinite(pointerPoint.x) ||
    !Number.isFinite(pointerPoint.y) ||
    !Number.isFinite(tracker.center.x) ||
    !Number.isFinite(tracker.center.y)
  ) {
    return null;
  }
  const dist = pointDistance(tracker.center, pointerPoint);
  if (dist < CONIC_CENTER_DEADZONE_PX) {
    return null;
  }

  const currentPointerDeg = computeAngleFromCenter(
    tracker.center,
    pointerPoint,
    tracker.lastPointerDegrees,
  );
  const delta = shortestSignedAngleDelta(tracker.lastPointerDegrees, currentPointerDeg);
  tracker.lastPointerDegrees = currentPointerDeg;
  tracker.accumulatedDeltaDegrees += delta;

  const nextDeg = normalizeHue(tracker.startAngleDegrees + tracker.accumulatedDeltaDegrees);
  const nextAngle = degreesToConicPosition(nextDeg, tracker.unit, {
    wrap: true,
    snap: true,
    shiftKey,
  });
  if (nextAngle === null || nextAngle.unit === '%') {
    return null;
  }
  return nextAngle;
}

/**
 * Computes the snapped `%` position (`0..100`) for adding a new stop when the
 * user taps empty space along the conic Stop ring.
 */
export function projectPointToConicRingPercent(
  center: Point2D,
  startAngleDegrees: number,
  point: Point2D,
  shiftKey: boolean,
): number | null {
  if (
    !Number.isFinite(center.x) ||
    !Number.isFinite(center.y) ||
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y)
  ) {
    return null;
  }
  if (pointDistance(center, point) < CONIC_CENTER_DEADZONE_PX) {
    return null;
  }
  const pointerDeg = computeAngleFromCenter(center, point, startAngleDegrees);
  const relativeDeg = normalizeHue(pointerDeg - startAngleDegrees);
  const rawPct = (relativeDeg / 360) * 100;
  const step = shiftKey ? 5 : 1;
  return clampChannel(Math.round(rawPct / step) * step, 0, 100);
}

// ============================================================================
// Repeating Base Period & Split SVG Arc Precision
// ============================================================================

export type ConicRepeatingPeriodStatus =
  | 'active'
  | 'full'
  | 'degenerate'
  | 'out-of-range'
  | 'uncalculable';

export interface ConicRepeatingPeriodInfo {
  readonly status: ConicRepeatingPeriodStatus;
  readonly startPercent: number | null;
  readonly endPercent: number | null;
  readonly spanPercent: number | null;
  readonly isDegenerate: boolean;
  readonly isOutOfRange: boolean;
  readonly usesEffectiveOmittedEndpoint: boolean;
}

/**
 * Computes the CSS Images Level 4 effective repeating base period for a conic
 * gradient without mutating the model:
 * - Effective first stop defaults to `0%` when omitted.
 * - Effective last stop defaults to `100%` when omitted.
 * - Intermediate explicit stops and hints raise `runningMax` per CSS Color Stop Fixup.
 * - Strictly distinguishes exact full-turn (`span === 100%` / `360deg`) from
 *   sub-full-turn periods (`span < 100%`, e.g. `99.999%` / `359.9964deg`).
 */
export function computeConicRepeatingPeriodInfo(
  stops: readonly GradientStop[],
): ConicRepeatingPeriodInfo {
  const colorIndices: number[] = [];
  for (let i = 0; i < stops.length; i += 1) {
    if (isColorStop(stops[i])) {
      colorIndices.push(i);
    }
  }
  if (colorIndices.length < 2) {
    return {
      status: 'uncalculable',
      startPercent: null,
      endPercent: null,
      spanPercent: null,
      isDegenerate: false,
      isOutOfRange: false,
      usesEffectiveOmittedEndpoint: false,
    };
  }

  const firstColorIdx = colorIndices[0];
  const lastColorIdx = colorIndices[colorIndices.length - 1];
  const firstStop = stops[firstColorIdx];

  let usesEffectiveOmittedEndpoint = false;

  let firstPercent: number;
  if (firstStop.position === undefined) {
    firstPercent = 0;
    usesEffectiveOmittedEndpoint = true;
  } else {
    if (!isAnglePercentage(firstStop.position)) {
      return {
        status: 'uncalculable',
        startPercent: null,
        endPercent: null,
        spanPercent: null,
        isDegenerate: false,
        isOutOfRange: false,
        usesEffectiveOmittedEndpoint: false,
      };
    }
    const resolved = conicPositionToPercent(firstStop.position);
    if (resolved === null) {
      return {
        status: 'uncalculable',
        startPercent: null,
        endPercent: null,
        spanPercent: null,
        isDegenerate: false,
        isOutOfRange: false,
        usesEffectiveOmittedEndpoint: false,
      };
    }
    firstPercent = resolved;
  }

  let runningMax = firstPercent;
  for (let i = firstColorIdx + 1; i <= lastColorIdx; i += 1) {
    const entry = stops[i];
    let effectivePercent: number | null = null;
    if (entry.position === undefined) {
      if (i === lastColorIdx) {
        effectivePercent = 100;
        usesEffectiveOmittedEndpoint = true;
      }
    } else {
      if (!isAnglePercentage(entry.position)) {
        return {
          status: 'uncalculable',
          startPercent: null,
          endPercent: null,
          spanPercent: null,
          isDegenerate: false,
          isOutOfRange: false,
          usesEffectiveOmittedEndpoint: false,
        };
      }
      effectivePercent = conicPositionToPercent(entry.position);
      if (effectivePercent === null) {
        return {
          status: 'uncalculable',
          startPercent: null,
          endPercent: null,
          spanPercent: null,
          isDegenerate: false,
          isOutOfRange: false,
          usesEffectiveOmittedEndpoint: false,
        };
      }
    }

    if (effectivePercent !== null && effectivePercent > runningMax) {
      runningMax = effectivePercent;
    }
  }

  const endPercent = normalizeZero(runningMax);
  const startPercent = normalizeZero(firstPercent);
  const spanPercent = normalizeZero(endPercent - startPercent);

  if (!Number.isFinite(spanPercent)) {
    return {
      status: 'uncalculable',
      startPercent: null,
      endPercent: null,
      spanPercent: null,
      isDegenerate: false,
      isOutOfRange: false,
      usesEffectiveOmittedEndpoint,
    };
  }

  if (spanPercent <= 0) {
    return {
      status: 'degenerate',
      startPercent,
      endPercent,
      spanPercent: 0,
      isDegenerate: true,
      isOutOfRange: startPercent < 0 || endPercent > 100,
      usesEffectiveOmittedEndpoint,
    };
  }

  if (startPercent < 0 || endPercent > 100) {
    return {
      status: 'out-of-range',
      startPercent,
      endPercent,
      spanPercent,
      isDegenerate: false,
      isOutOfRange: true,
      usesEffectiveOmittedEndpoint,
    };
  }

  // Strictly distinguish exact 100% (360deg) from < 100% (e.g. 99.999% / 359.9964deg)
  const isExactFullTurn = startPercent === 0 && endPercent === 100 && spanPercent === 100;
  return {
    status: isExactFullTurn ? 'full' : 'active',
    startPercent,
    endPercent,
    spanPercent,
    isDegenerate: false,
    isOutOfRange: false,
    usesEffectiveOmittedEndpoint,
  };
}

export interface ConicRepeatingArcGeometry {
  readonly kind: 'arc' | 'full-circle';
  readonly center: Point2D;
  readonly radius: number;
  readonly startAngleDeg: number;
  readonly endAngleDeg: number;
  readonly spanDegrees: number;
  /** Number of SVG `A` arc commands (`1` for `<= 180deg`, `2` for `(180deg, 360deg)`, `0` for exact full circle) */
  readonly segmentCount: 0 | 1 | 2;
  /** SVG path `d` attribute for `kind === 'arc'`, or `null` for `kind === 'full-circle'` */
  readonly pathD: string | null;
  readonly startTickInner: Point2D;
  readonly startTickOuter: Point2D;
  readonly endTickInner: Point2D;
  readonly endTickOuter: Point2D;
}

/**
 * Builds the SVG repeating base-period arc geometry along `radius`:
 * - Only returns `kind: 'full-circle'` when `repeatingPeriod.status === 'full'`
 *   (strictly `0%..100%`, exact `360deg`).
 * - For ANY `0 < spanDegrees < 360` (including `359.99deg` / `359.999deg`), returns
 *   `kind: 'arc'` and splits arcs `> 180deg` into 2 consecutive SVG `A` segments
 *   (`<= 180deg` each) so SVG never collapses near-360deg arcs or conflates them
 *   with a closed full circle.
 */
export function buildConicRepeatingArc(
  center: Point2D,
  radius: number,
  startAngleDegrees: number,
  repeatingPeriod: ConicRepeatingPeriodInfo | null,
): ConicRepeatingArcGeometry | null {
  if (
    repeatingPeriod === null ||
    (repeatingPeriod.status !== 'active' && repeatingPeriod.status !== 'full') ||
    repeatingPeriod.startPercent === null ||
    repeatingPeriod.endPercent === null ||
    repeatingPeriod.spanPercent === null ||
    !Number.isFinite(center.x) ||
    !Number.isFinite(center.y) ||
    !Number.isFinite(radius) ||
    radius <= 0 ||
    !Number.isFinite(startAngleDegrees)
  ) {
    return null;
  }

  const startDeg = normalizeZero(startAngleDegrees + repeatingPeriod.startPercent * 3.6);
  const endDeg = normalizeZero(startAngleDegrees + repeatingPeriod.endPercent * 3.6);
  const spanDegrees = normalizeZero(repeatingPeriod.spanPercent * 3.6);
  if (!Number.isFinite(spanDegrees) || spanDegrees <= 0) {
    return null;
  }

  const tickHalf = 5;
  const startTickInner = pointOnConicRay(center, startDeg, Math.max(0, radius - tickHalf));
  const startTickOuter = pointOnConicRay(center, startDeg, radius + tickHalf);
  const endTickInner = pointOnConicRay(center, endDeg, Math.max(0, radius - tickHalf));
  const endTickOuter = pointOnConicRay(center, endDeg, radius + tickHalf);

  if (repeatingPeriod.status === 'full') {
    return {
      kind: 'full-circle',
      center,
      radius,
      startAngleDeg: startDeg,
      endAngleDeg: endDeg,
      spanDegrees: 360,
      segmentCount: 0,
      pathD: null,
      startTickInner,
      startTickOuter,
      endTickInner,
      endTickOuter,
    };
  }

  const startPt = pointOnConicRay(center, startDeg, radius);
  const endPt = pointOnConicRay(center, endDeg, radius);

  if (spanDegrees <= 180) {
    const pathD = `M ${startPt.x} ${startPt.y} A ${radius} ${radius} 0 0 1 ${endPt.x} ${endPt.y}`;
    return {
      kind: 'arc',
      center,
      radius,
      startAngleDeg: startDeg,
      endAngleDeg: endDeg,
      spanDegrees,
      segmentCount: 1,
      pathD,
      startTickInner,
      startTickOuter,
      endTickInner,
      endTickOuter,
    };
  }

  // Split `(180deg, 360deg)` into two non-degenerate `<= 180deg` SVG arc segments
  const midDeg = startDeg + spanDegrees / 2;
  const midPt = pointOnConicRay(center, midDeg, radius);
  const pathD = `M ${startPt.x} ${startPt.y} A ${radius} ${radius} 0 0 1 ${midPt.x} ${midPt.y} A ${radius} ${radius} 0 0 1 ${endPt.x} ${endPt.y}`;

  return {
    kind: 'arc',
    center,
    radius,
    startAngleDeg: startDeg,
    endAngleDeg: endDeg,
    spanDegrees,
    segmentCount: 2,
    pathD,
    startTickInner,
    startTickOuter,
    endTickInner,
    endTickOuter,
  };
}
