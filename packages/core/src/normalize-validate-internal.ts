import {
  LINEAR_SIDE_OR_CORNERS,
  RADIAL_EXTENTS,
  RADIAL_SHAPES,
  type GradientKind,
  type LinearSideOrCorner,
  type RadialExtent,
  type RadialShape,
} from './gradient.ts';
import {
  HORIZONTAL_POSITION_EDGES,
  HORIZONTAL_POSITION_KEYWORDS,
  VERTICAL_POSITION_EDGES,
  VERTICAL_POSITION_KEYWORDS,
  type HorizontalPositionEdge,
  type HorizontalPositionKeyword,
  type VerticalPositionEdge,
  type VerticalPositionKeyword,
} from './position.ts';
import type { ColorStop, GradientStop } from './stop.ts';
import {
  isAngleUnit,
  isLengthUnit,
  isPercentageUnit,
  type AngleUnit,
  type LengthUnit,
  type StopPosition,
} from './units.ts';

export type ComparablePositionGroup =
  | 'conic'
  | '%'
  | 'abs-length'
  | 'rel:em'
  | 'rel:rem'
  | 'rel:vw'
  | 'rel:vh'
  | 'rel:vmin'
  | 'rel:vmax';

export type ExactComparisonResult = -1 | 0 | 1 | null;

const LINEAR_SIDE_OR_CORNER_SET: ReadonlySet<string> = new Set<string>(LINEAR_SIDE_OR_CORNERS);
const RADIAL_SHAPE_SET: ReadonlySet<string> = new Set<string>(RADIAL_SHAPES);
const RADIAL_EXTENT_SET: ReadonlySet<string> = new Set<string>(RADIAL_EXTENTS);
const HORIZONTAL_KEYWORD_SET: ReadonlySet<string> = new Set<string>(HORIZONTAL_POSITION_KEYWORDS);
const HORIZONTAL_EDGE_SET: ReadonlySet<string> = new Set<string>(HORIZONTAL_POSITION_EDGES);
const VERTICAL_KEYWORD_SET: ReadonlySet<string> = new Set<string>(VERTICAL_POSITION_KEYWORDS);
const VERTICAL_EDGE_SET: ReadonlySet<string> = new Set<string>(VERTICAL_POSITION_EDGES);

/**
 * Exact integer scales for rational conic units (in units of 1/3600 turn):
 * 1 turn = 3600, 1% = 36, 1deg = 10, 1grad = 9.
 */
const RATIONAL_CONIC_SCALE: Readonly<Record<string, bigint>> = {
  turn: 3600n,
  '%': 36n,
  deg: 10n,
  grad: 9n,
};

/**
 * Exact integer scales for CSS absolute length units (in units of 1/36576 inch):
 * 1in = 96px = 72pt = 6pc = 2.54cm = 25.4mm.
 */
const ABSOLUTE_LENGTH_SCALE: Readonly<Record<string, bigint>> = {
  in: 36576n,
  cm: 14400n,
  mm: 1440n,
  pc: 6096n,
  pt: 508n,
  px: 381n,
};

const TWO_PI = 2 * Math.PI;
const TWO_PI_ULP = 2 ** -50;
const TWO_PI_LOWER = TWO_PI - TWO_PI_ULP;
const TWO_PI_UPPER = TWO_PI + TWO_PI_ULP;

const FLOAT64_BUFFER = new ArrayBuffer(8);
const FLOAT64_VIEW = new DataView(FLOAT64_BUFFER);

interface ExactFloat {
  readonly negative: boolean;
  readonly mantissa: bigint;
  readonly exp: number;
}

function decomposeFiniteNonZero(value: number): ExactFloat {
  FLOAT64_VIEW.setFloat64(0, value, false);
  const bits = FLOAT64_VIEW.getBigUint64(0, false);
  const negative = bits >> 63n === 1n;
  const rawExp = Number((bits >> 52n) & 0x7ffn);
  const frac = bits & 0xfffffffffffffn;
  if (rawExp === 0) {
    return { negative, mantissa: frac, exp: -1074 };
  }
  return { negative, mantissa: (1n << 52n) + frac, exp: rawExp - 1075 };
}

const EXACT_TWO_PI = decomposeFiniteNonZero(TWO_PI);
const EXACT_TWO_PI_LOWER = decomposeFiniteNonZero(TWO_PI_LOWER);
const EXACT_TWO_PI_UPPER = decomposeFiniteNonZero(TWO_PI_UPPER);

function compareExactPositiveScaled(
  lhsMantissa: bigint,
  lhsExp: number,
  rhsMantissa: bigint,
  rhsExp: number,
  maxExpDiff: number,
): -1 | 0 | 1 {
  const expDiff = lhsExp - rhsExp;
  if (expDiff > maxExpDiff) {
    return 1;
  }
  if (expDiff < -maxExpDiff) {
    return -1;
  }
  let lhs = lhsMantissa;
  let rhs = rhsMantissa;
  if (expDiff > 0) {
    lhs <<= BigInt(expDiff);
  } else if (expDiff < 0) {
    rhs <<= BigInt(-expDiff);
  }
  if (lhs < rhs) {
    return -1;
  }
  if (lhs > rhs) {
    return 1;
  }
  return 0;
}

function compareExactPositiveScaledWithTolerance(
  lhsMantissa: bigint,
  lhsExp: number,
  rhsMantissa: bigint,
  rhsExp: number,
  maxExpDiff: number,
): ExactComparisonResult {
  const expDiff = lhsExp - rhsExp;
  if (expDiff > maxExpDiff) {
    return 1;
  }
  if (expDiff < -maxExpDiff) {
    return -1;
  }
  let lhs = lhsMantissa;
  let rhs = rhsMantissa;
  if (expDiff > 0) {
    lhs <<= BigInt(expDiff);
  } else if (expDiff < 0) {
    rhs <<= BigInt(-expDiff);
  }
  if (lhs === rhs) {
    return 0;
  }
  const diff = lhs > rhs ? lhs - rhs : rhs - lhs;
  const maxVal = lhs > rhs ? lhs : rhs;
  if (diff << 50n <= maxVal) {
    return null;
  }
  return lhs < rhs ? -1 : 1;
}

function compareExactRationalValuesForSort(
  aValue: number,
  aScale: bigint,
  bValue: number,
  bScale: bigint,
): -1 | 0 | 1 {
  if (aValue === 0 && bValue === 0) {
    return 0;
  }
  if ((aValue <= 0 && bValue > 0) || (aValue < 0 && bValue >= 0)) {
    return -1;
  }
  if ((aValue >= 0 && bValue < 0) || (aValue > 0 && bValue <= 0)) {
    return 1;
  }
  const da = decomposeFiniteNonZero(aValue);
  const db = decomposeFiniteNonZero(bValue);
  const magCmp = compareExactPositiveScaled(
    da.mantissa * aScale,
    da.exp,
    db.mantissa * bScale,
    db.exp,
    72,
  );
  return da.negative ? (magCmp === 0 ? 0 : magCmp === 1 ? -1 : 1) : magCmp;
}

function compareExactRationalValuesConservative(
  aValue: number,
  aScale: bigint,
  bValue: number,
  bScale: bigint,
): ExactComparisonResult {
  if (aValue === 0 && bValue === 0) {
    return 0;
  }
  if ((aValue <= 0 && bValue > 0) || (aValue < 0 && bValue >= 0)) {
    return -1;
  }
  if ((aValue >= 0 && bValue < 0) || (aValue > 0 && bValue <= 0)) {
    return 1;
  }
  const da = decomposeFiniteNonZero(aValue);
  const db = decomposeFiniteNonZero(bValue);
  const magCmp = compareExactPositiveScaledWithTolerance(
    da.mantissa * aScale,
    da.exp,
    db.mantissa * bScale,
    db.exp,
    72,
  );
  if (magCmp === null || magCmp === 0) {
    return magCmp;
  }
  return da.negative ? (magCmp === 1 ? -1 : 1) : magCmp;
}

function compareRadWithRationalExactForSort(
  radValue: number,
  otherValue: number,
  otherScale: bigint,
): -1 | 0 | 1 {
  if (radValue === 0 && otherValue === 0) {
    return 0;
  }
  if ((radValue <= 0 && otherValue > 0) || (radValue < 0 && otherValue >= 0)) {
    return -1;
  }
  if ((radValue >= 0 && otherValue < 0) || (radValue > 0 && otherValue <= 0)) {
    return 1;
  }
  const dr = decomposeFiniteNonZero(radValue);
  const do_ = decomposeFiniteNonZero(otherValue);
  const magCmp = compareExactPositiveScaled(
    dr.mantissa * 3600n,
    dr.exp,
    do_.mantissa * otherScale * EXACT_TWO_PI.mantissa,
    do_.exp + EXACT_TWO_PI.exp,
    125,
  );
  return dr.negative ? (magCmp === 0 ? 0 : magCmp === 1 ? -1 : 1) : magCmp;
}

function compareRadWithRationalConservative(
  radValue: number,
  otherValue: number,
  otherScale: bigint,
): ExactComparisonResult {
  if (radValue === 0 && otherValue === 0) {
    return 0;
  }
  if ((radValue <= 0 && otherValue > 0) || (radValue < 0 && otherValue >= 0)) {
    return -1;
  }
  if ((radValue >= 0 && otherValue < 0) || (radValue > 0 && otherValue <= 0)) {
    return 1;
  }
  const dr = decomposeFiniteNonZero(radValue);
  const do_ = decomposeFiniteNonZero(otherValue);
  const lhsMantissa = dr.mantissa * 3600n;
  const cmpLow = compareExactPositiveScaled(
    lhsMantissa,
    dr.exp,
    do_.mantissa * otherScale * EXACT_TWO_PI_LOWER.mantissa,
    do_.exp + EXACT_TWO_PI_LOWER.exp,
    125,
  );
  const cmpHigh = compareExactPositiveScaled(
    lhsMantissa,
    dr.exp,
    do_.mantissa * otherScale * EXACT_TWO_PI_UPPER.mantissa,
    do_.exp + EXACT_TWO_PI_UPPER.exp,
    125,
  );

  if (!dr.negative) {
    if (cmpLow < 0) {
      return -1;
    }
    if (cmpHigh > 0) {
      return 1;
    }
    return null;
  }

  if (cmpHigh > 0) {
    return -1;
  }
  if (cmpLow < 0) {
    return 1;
  }
  return null;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isNonEmptyTrimmedString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isLinearSideOrCorner(value: unknown): value is LinearSideOrCorner {
  return typeof value === 'string' && LINEAR_SIDE_OR_CORNER_SET.has(value);
}

export function isRadialShape(value: unknown): value is RadialShape {
  return typeof value === 'string' && RADIAL_SHAPE_SET.has(value);
}

export function isRadialExtent(value: unknown): value is RadialExtent {
  return typeof value === 'string' && RADIAL_EXTENT_SET.has(value);
}

export function isHorizontalPositionKeywordValue(
  value: unknown,
): value is HorizontalPositionKeyword {
  return typeof value === 'string' && HORIZONTAL_KEYWORD_SET.has(value);
}

export function isHorizontalPositionEdgeValue(value: unknown): value is HorizontalPositionEdge {
  return typeof value === 'string' && HORIZONTAL_EDGE_SET.has(value);
}

export function isVerticalPositionKeywordValue(value: unknown): value is VerticalPositionKeyword {
  return typeof value === 'string' && VERTICAL_KEYWORD_SET.has(value);
}

export function isVerticalPositionEdgeValue(value: unknown): value is VerticalPositionEdge {
  return typeof value === 'string' && VERTICAL_EDGE_SET.has(value);
}

export function isKnownPositionUnit(value: unknown): boolean {
  return isAngleUnit(value) || isLengthUnit(value) || isPercentageUnit(value);
}

export function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

export function clampFinite(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return value;
  }
  if (value < min) {
    return min === 0 ? 0 : min;
  }
  if (value > max) {
    return max === 0 ? 0 : max;
  }
  return value === 0 ? 0 : value;
}

export function getAnglePeriod(unit: AngleUnit): number {
  switch (unit) {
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

/**
 * Wraps finite values into [0, period) without adding `period` to already-positive
 * values or positive remainders, preserving precision for tiny positive numbers.
 */
export function wrapPeriodic(value: number, period: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(period) || period <= 0) {
    return value;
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

export function isWithinPeriodicRange(value: number, period: number): boolean {
  return Number.isFinite(value) && value >= 0 && value < period;
}

export function getStopPositionComparableGroup(
  kind: GradientKind,
  position: unknown,
): ComparablePositionGroup | null {
  if (!isRecord(position) || !isFiniteNumber(position.value)) {
    return null;
  }
  const unit = position.unit;
  if (kind === 'conic') {
    if (isAngleUnit(unit) || isPercentageUnit(unit)) {
      return 'conic';
    }
    return null;
  }
  if (isPercentageUnit(unit)) {
    return '%';
  }
  if (isLengthUnit(unit)) {
    if (unit in ABSOLUTE_LENGTH_SCALE) {
      return 'abs-length';
    }
    return `rel:${unit as Exclude<LengthUnit, 'px' | 'cm' | 'mm' | 'in' | 'pt' | 'pc'>}`;
  }
  return null;
}

/**
 * Exact / conservative comparison for validation diagnostics.
 * Returns -1 (a < b), 0 (a === b), 1 (a > b), or null when incomparable or
 * within transcendental `2π` rounding uncertainty (`rad` vs non-`rad`).
 */
export function compareComparablePositionsConservative(
  group: ComparablePositionGroup,
  a: StopPosition,
  b: StopPosition,
): ExactComparisonResult {
  if (a.unit === b.unit) {
    if (a.value < b.value) {
      return -1;
    }
    if (a.value > b.value) {
      return 1;
    }
    return 0;
  }

  if (group === 'abs-length') {
    const scaleA = ABSOLUTE_LENGTH_SCALE[a.unit];
    const scaleB = ABSOLUTE_LENGTH_SCALE[b.unit];
    if (scaleA === undefined || scaleB === undefined) {
      return null;
    }
    return compareExactRationalValuesConservative(a.value, scaleA, b.value, scaleB);
  }

  if (group === 'conic') {
    if (a.unit === 'rad') {
      const scaleB = RATIONAL_CONIC_SCALE[b.unit];
      if (scaleB === undefined) {
        return null;
      }
      return compareRadWithRationalConservative(a.value, b.value, scaleB);
    }
    if (b.unit === 'rad') {
      const scaleA = RATIONAL_CONIC_SCALE[a.unit];
      if (scaleA === undefined) {
        return null;
      }
      const reversed = compareRadWithRationalConservative(b.value, a.value, scaleA);
      return reversed === null ? null : reversed === 0 ? 0 : reversed === 1 ? -1 : 1;
    }
    const scaleA = RATIONAL_CONIC_SCALE[a.unit];
    const scaleB = RATIONAL_CONIC_SCALE[b.unit];
    if (scaleA === undefined || scaleB === undefined) {
      return null;
    }
    return compareExactRationalValuesConservative(a.value, scaleA, b.value, scaleB);
  }

  return null;
}

/**
 * Strictly transitive total preorder comparator for sorting stops within the
 * same `ComparablePositionGroup`.
 */
export function compareComparablePositionsForSort(
  group: ComparablePositionGroup,
  a: StopPosition,
  b: StopPosition,
): -1 | 0 | 1 {
  if (a.unit === b.unit) {
    if (a.value < b.value) {
      return -1;
    }
    if (a.value > b.value) {
      return 1;
    }
    return 0;
  }

  if (group === 'abs-length') {
    const scaleA = ABSOLUTE_LENGTH_SCALE[a.unit];
    const scaleB = ABSOLUTE_LENGTH_SCALE[b.unit];
    if (scaleA !== undefined && scaleB !== undefined) {
      return compareExactRationalValuesForSort(a.value, scaleA, b.value, scaleB);
    }
  }

  if (group === 'conic') {
    if (a.unit === 'rad') {
      const scaleB = RATIONAL_CONIC_SCALE[b.unit];
      if (scaleB !== undefined) {
        return compareRadWithRationalExactForSort(a.value, b.value, scaleB);
      }
    } else if (b.unit === 'rad') {
      const scaleA = RATIONAL_CONIC_SCALE[a.unit];
      if (scaleA !== undefined) {
        const reversed = compareRadWithRationalExactForSort(b.value, a.value, scaleA);
        return reversed === 0 ? 0 : reversed === 1 ? -1 : 1;
      }
    } else {
      const scaleA = RATIONAL_CONIC_SCALE[a.unit];
      const scaleB = RATIONAL_CONIC_SCALE[b.unit];
      if (scaleA !== undefined && scaleB !== undefined) {
        return compareExactRationalValuesForSort(a.value, scaleA, b.value, scaleB);
      }
    }
  }

  return 0;
}

/**
 * Conservatively checks whether `candidate <= reference` can be statically proven,
 * including safe cross-unit zero-boundary checks (since CSS gradient scale factors are >= 0).
 */
export function provePositionLessThanOrEqual(
  kind: GradientKind,
  candidate: StopPosition,
  reference: StopPosition,
): boolean | null {
  if (candidate.value <= 0 && reference.value >= 0) {
    return true;
  }
  if (
    (candidate.value > 0 && reference.value <= 0) ||
    (candidate.value >= 0 && reference.value < 0)
  ) {
    return false;
  }

  const candidateGroup = getStopPositionComparableGroup(kind, candidate);
  const referenceGroup = getStopPositionComparableGroup(kind, reference);
  if (candidateGroup === null || referenceGroup === null || candidateGroup !== referenceGroup) {
    return null;
  }

  const cmp = compareComparablePositionsConservative(candidateGroup, candidate, reference);
  if (cmp === null) {
    return null;
  }
  return cmp <= 0;
}

function isRuntimeColorStop(stop: unknown): stop is ColorStop {
  return isRecord(stop) && stop.kind === 'color';
}

function isRuntimeColorHint(stop: unknown): boolean {
  return isRecord(stop) && stop.kind === 'hint';
}

/**
 * Checks whether sorting the contiguous segment `[segStart, segEnd]` preserves:
 * 1. Every `ColorHint` in the segment originally sat between two valid `ColorStop`s
 *    (never silently hides an invalid original hint placement).
 * 2. After sorting, no `ColorHint` in the segment is placed at index 0, at the last
 *    index, or adjacent to another `ColorHint` (including boundaries with adjacent segments).
 * 3. Every `ColorHint` in the segment remains between the exact same unordered pair of
 *    neighboring `ColorStop` references as before sorting.
 */
export function canSafelyApplySortedSegment(
  originalStops: readonly GradientStop[],
  segStart: number,
  segEnd: number,
  sortedSegment: readonly GradientStop[],
): boolean {
  const origNeighborsByHint = new Map<GradientStop, readonly [ColorStop, ColorStop]>();

  for (let i = segStart; i <= segEnd; i += 1) {
    const stop = originalStops[i];
    if (!isRuntimeColorHint(stop)) {
      continue;
    }
    if (i === 0 || i === originalStops.length - 1) {
      return false;
    }
    const prev = originalStops[i - 1];
    const next = originalStops[i + 1];
    if (!isRuntimeColorStop(prev) || !isRuntimeColorStop(next)) {
      return false;
    }
    origNeighborsByHint.set(stop, [prev, next]);
  }

  if (segStart > 0 && isRuntimeColorHint(originalStops[segStart - 1])) {
    if (sortedSegment[0] !== originalStops[segStart]) {
      return false;
    }
  }

  if (segEnd < originalStops.length - 1 && isRuntimeColorHint(originalStops[segEnd + 1])) {
    if (sortedSegment[sortedSegment.length - 1] !== originalStops[segEnd]) {
      return false;
    }
  }

  if (origNeighborsByHint.size === 0) {
    return true;
  }

  const getCandidateStopAt = (index: number): unknown => {
    if (index < 0 || index >= originalStops.length) {
      return undefined;
    }
    if (index >= segStart && index <= segEnd) {
      return sortedSegment[index - segStart];
    }
    return originalStops[index];
  };

  for (let offset = 0; offset < sortedSegment.length; offset += 1) {
    const candidateIndex = segStart + offset;
    const stop = sortedSegment[offset];
    if (!isRuntimeColorHint(stop)) {
      continue;
    }
    if (candidateIndex === 0 || candidateIndex === originalStops.length - 1) {
      return false;
    }
    const nextPrev = getCandidateStopAt(candidateIndex - 1);
    const nextNext = getCandidateStopAt(candidateIndex + 1);
    if (!isRuntimeColorStop(nextPrev) || !isRuntimeColorStop(nextNext)) {
      return false;
    }
    const originalPair = origNeighborsByHint.get(stop);
    if (originalPair === undefined) {
      return false;
    }
    const [origPrev, origNext] = originalPair;
    const samePair =
      (nextPrev === origPrev && nextNext === origNext) ||
      (nextPrev === origNext && nextNext === origPrev);
    if (!samePair) {
      return false;
    }
  }

  return true;
}
