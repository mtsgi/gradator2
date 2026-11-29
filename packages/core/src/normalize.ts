import type { Color, HslColor, SrgbColor } from './color.ts';
import {
  isGradientKind,
  type Gradient,
  type GradientKind,
  type LinearDirection,
  type RadialSize,
} from './gradient.ts';
import {
  canSafelyApplySortedSegment,
  clampFinite,
  compareComparablePositionsForSort,
  getAnglePeriod,
  getStopPositionComparableGroup,
  isFiniteNumber,
  isRecord,
  normalizeZero,
  wrapPeriodic,
  type ComparablePositionGroup,
} from './normalize-validate-internal.ts';
import type { GradientVariantOf } from './operation-result.ts';
import type { GradientPosition, HorizontalPosition, VerticalPosition } from './position.ts';
import type { GradientStop } from './stop.ts';
import {
  isAngleUnit,
  isLengthUnit,
  isPercentageUnit,
  type Angle,
  type Length,
  type LengthPercentage,
  type StopPosition,
} from './units.ts';

export interface NormalizeGradientOptions {
  /**
   * Editing-oriented option to stably sort contiguous comparable stop segments
   * in ascending order (default: false).
   *
   * Unlike CSS Color Stop Fixup (which clamps out-of-order stops without
   * reordering them), sorting stops can change CSS semantics and visual output.
   */
  readonly sortStops?: boolean;
  /**
   * Wrap LinearGradient direction angle and ConicGradient angle into
   * `[0, fullTurn)` while preserving the original angle unit (default: true).
   */
  readonly normalizeAngles?: boolean;
  /**
   * Clamp finite sRGB channels (`0..255`), wrap finite HSL hue (`[0, 360)`),
   * clamp finite HSL saturation/lightness (`0..100`), and clamp finite alpha
   * (`0..1`) within Gradator's initial color model range (default: true).
   */
  readonly clampColors?: boolean;
}

function normalizeAngleValue(angleValue: Angle, wrap: boolean): Angle {
  if (!isRecord(angleValue) || !isAngleUnit(angleValue.unit) || !isFiniteNumber(angleValue.value)) {
    return angleValue;
  }
  const nextValue = wrap
    ? wrapPeriodic(angleValue.value, getAnglePeriod(angleValue.unit))
    : normalizeZero(angleValue.value);
  if (Object.is(nextValue, angleValue.value)) {
    return angleValue;
  }
  return { ...angleValue, value: nextValue };
}

function normalizeLengthZero(lengthValue: Length): Length {
  if (
    !isRecord(lengthValue) ||
    !isLengthUnit(lengthValue.unit) ||
    !isFiniteNumber(lengthValue.value)
  ) {
    return lengthValue;
  }
  const nextValue = normalizeZero(lengthValue.value);
  if (Object.is(nextValue, lengthValue.value)) {
    return lengthValue;
  }
  return { ...lengthValue, value: nextValue };
}

function normalizeLengthPercentageZero(value: LengthPercentage): LengthPercentage {
  if (
    !isRecord(value) ||
    !(isLengthUnit(value.unit) || isPercentageUnit(value.unit)) ||
    !isFiniteNumber(value.value)
  ) {
    return value;
  }
  const nextValue = normalizeZero(value.value);
  if (Object.is(nextValue, value.value)) {
    return value;
  }
  return { ...value, value: nextValue };
}

function normalizeStopPositionZero(position: StopPosition): StopPosition {
  if (
    !isRecord(position) ||
    !(
      isAngleUnit(position.unit) ||
      isLengthUnit(position.unit) ||
      isPercentageUnit(position.unit)
    ) ||
    !isFiniteNumber(position.value)
  ) {
    return position;
  }
  const nextValue = normalizeZero(position.value);
  if (Object.is(nextValue, position.value)) {
    return position;
  }
  return { ...position, value: nextValue };
}

function normalizeLinearDirection(
  direction: LinearDirection | undefined,
  wrapAngles: boolean,
): LinearDirection | undefined {
  if (direction === undefined || !isRecord(direction)) {
    return direction;
  }
  if (direction.kind === 'angle') {
    const nextAngle = normalizeAngleValue(direction.angle, wrapAngles);
    if (Object.is(nextAngle, direction.angle)) {
      return direction;
    }
    return { ...direction, angle: nextAngle };
  }
  return direction;
}

function normalizeRadialSize(size: RadialSize | undefined): RadialSize | undefined {
  if (size === undefined || !isRecord(size)) {
    return size;
  }
  if (size.kind === 'length') {
    const nextRadius = normalizeLengthZero(size.radius);
    if (Object.is(nextRadius, size.radius)) {
      return size;
    }
    return { ...size, radius: nextRadius };
  }
  if (size.kind === 'radii') {
    const nextX = normalizeLengthPercentageZero(size.x);
    const nextY = normalizeLengthPercentageZero(size.y);
    if (Object.is(nextX, size.x) && Object.is(nextY, size.y)) {
      return size;
    }
    return { ...size, x: nextX, y: nextY };
  }
  return size;
}

function normalizeHorizontalPosition(position: HorizontalPosition): HorizontalPosition {
  if (!isRecord(position)) {
    return position;
  }
  if (position.kind === 'value') {
    const nextValue = normalizeLengthPercentageZero(position.value);
    if (Object.is(nextValue, position.value)) {
      return position;
    }
    return { ...position, value: nextValue };
  }
  if (position.kind === 'edge-offset') {
    const nextOffset = normalizeLengthPercentageZero(position.offset);
    if (Object.is(nextOffset, position.offset)) {
      return position;
    }
    return { ...position, offset: nextOffset };
  }
  return position;
}

function normalizeVerticalPosition(position: VerticalPosition): VerticalPosition {
  if (!isRecord(position)) {
    return position;
  }
  if (position.kind === 'value') {
    const nextValue = normalizeLengthPercentageZero(position.value);
    if (Object.is(nextValue, position.value)) {
      return position;
    }
    return { ...position, value: nextValue };
  }
  if (position.kind === 'edge-offset') {
    const nextOffset = normalizeLengthPercentageZero(position.offset);
    if (Object.is(nextOffset, position.offset)) {
      return position;
    }
    return { ...position, offset: nextOffset };
  }
  return position;
}

function normalizeGradientPosition(
  position: GradientPosition | undefined,
): GradientPosition | undefined {
  if (position === undefined || !isRecord(position)) {
    return position;
  }
  const nextX = normalizeHorizontalPosition(position.x);
  const nextY = normalizeVerticalPosition(position.y);
  if (Object.is(nextX, position.x) && Object.is(nextY, position.y)) {
    return position;
  }
  return { ...position, x: nextX, y: nextY };
}

function normalizeSrgbColor(color: SrgbColor, clamp: boolean): SrgbColor {
  const nextR = isFiniteNumber(color.r)
    ? clamp
      ? clampFinite(color.r, 0, 255)
      : normalizeZero(color.r)
    : color.r;
  const nextG = isFiniteNumber(color.g)
    ? clamp
      ? clampFinite(color.g, 0, 255)
      : normalizeZero(color.g)
    : color.g;
  const nextB = isFiniteNumber(color.b)
    ? clamp
      ? clampFinite(color.b, 0, 255)
      : normalizeZero(color.b)
    : color.b;
  const nextAlpha = isFiniteNumber(color.alpha)
    ? clamp
      ? clampFinite(color.alpha, 0, 1)
      : normalizeZero(color.alpha)
    : color.alpha;

  if (
    Object.is(nextR, color.r) &&
    Object.is(nextG, color.g) &&
    Object.is(nextB, color.b) &&
    Object.is(nextAlpha, color.alpha)
  ) {
    return color;
  }
  return { ...color, r: nextR, g: nextG, b: nextB, alpha: nextAlpha };
}

function normalizeHslColor(color: HslColor, clamp: boolean): HslColor {
  const nextH = isFiniteNumber(color.h)
    ? clamp
      ? wrapPeriodic(color.h, 360)
      : normalizeZero(color.h)
    : color.h;
  const nextS = isFiniteNumber(color.s)
    ? clamp
      ? clampFinite(color.s, 0, 100)
      : normalizeZero(color.s)
    : color.s;
  const nextL = isFiniteNumber(color.l)
    ? clamp
      ? clampFinite(color.l, 0, 100)
      : normalizeZero(color.l)
    : color.l;
  const nextAlpha = isFiniteNumber(color.alpha)
    ? clamp
      ? clampFinite(color.alpha, 0, 1)
      : normalizeZero(color.alpha)
    : color.alpha;

  if (
    Object.is(nextH, color.h) &&
    Object.is(nextS, color.s) &&
    Object.is(nextL, color.l) &&
    Object.is(nextAlpha, color.alpha)
  ) {
    return color;
  }
  return { ...color, h: nextH, s: nextS, l: nextL, alpha: nextAlpha };
}

function normalizeColor(color: Color, clamp: boolean): Color {
  if (!isRecord(color)) {
    return color;
  }
  if (color.space === 'srgb') {
    return normalizeSrgbColor(color, clamp);
  }
  if (color.space === 'hsl') {
    return normalizeHslColor(color, clamp);
  }
  return color;
}

function normalizeSingleStop<TStop extends GradientStop>(stop: TStop, clampColors: boolean): TStop {
  if (!isRecord(stop)) {
    return stop;
  }
  if (stop.kind === 'color') {
    const nextColor = normalizeColor(stop.color, clampColors);
    const nextPosition =
      stop.position === undefined ? undefined : normalizeStopPositionZero(stop.position);
    if (Object.is(nextColor, stop.color) && Object.is(nextPosition, stop.position)) {
      return stop;
    }
    return {
      ...stop,
      ...(Object.is(nextColor, stop.color) ? {} : { color: nextColor }),
      ...(Object.is(nextPosition, stop.position) ? {} : { position: nextPosition }),
    } as TStop;
  }
  if (stop.kind === 'hint') {
    const nextPosition =
      stop.position === undefined ? stop.position : normalizeStopPositionZero(stop.position);
    if (Object.is(nextPosition, stop.position)) {
      return stop;
    }
    return { ...stop, position: nextPosition } as TStop;
  }
  return stop;
}

function sortComparableStopSegments<TStop extends GradientStop>(
  kind: GradientKind,
  stops: readonly TStop[],
): readonly TStop[] {
  if (stops.length < 2) {
    return stops;
  }

  const groups: (ComparablePositionGroup | null)[] = [];
  for (let i = 0; i < stops.length; i += 1) {
    if (!Object.hasOwn(stops, i)) {
      groups.push(null);
      continue;
    }
    const stop = stops[i];
    if (!isRecord(stop) || (stop.kind !== 'color' && stop.kind !== 'hint')) {
      groups.push(null);
      continue;
    }
    groups.push(getStopPositionComparableGroup(kind, stop.position));
  }

  let result: TStop[] | undefined;
  let i = 0;
  while (i < stops.length) {
    const group = groups[i];
    if (group === null) {
      i += 1;
      continue;
    }

    const segStart = i;
    while (i + 1 < stops.length && groups[i + 1] === group) {
      i += 1;
    }
    const segEnd = i;
    i += 1;

    if (segEnd === segStart) {
      continue;
    }

    const segment = stops.slice(segStart, segEnd + 1);
    const sorted = [...segment].sort((a, b) =>
      compareComparablePositionsForSort(
        group,
        a.position as StopPosition,
        b.position as StopPosition,
      ),
    );

    let reordered = false;
    for (let offset = 0; offset < sorted.length; offset += 1) {
      if (!Object.is(sorted[offset], segment[offset])) {
        reordered = true;
        break;
      }
    }

    if (!reordered) {
      continue;
    }

    if (!canSafelyApplySortedSegment(stops, segStart, segEnd, sorted)) {
      continue;
    }

    if (result === undefined) {
      result = [];
      result.length = stops.length;
      for (let k = 0; k < stops.length; k += 1) {
        if (Object.hasOwn(stops, k)) {
          result[k] = stops[k];
        }
      }
    }

    for (let offset = 0; offset < sorted.length; offset += 1) {
      result[segStart + offset] = sorted[offset];
    }
  }

  return result ?? stops;
}

function normalizeStops<TStop extends GradientStop>(
  kind: GradientKind,
  stops: readonly TStop[],
  clampColors: boolean,
  sortStops: boolean,
): readonly TStop[] {
  if (!Array.isArray(stops)) {
    return stops;
  }

  let normalizedArray: TStop[] | undefined;
  for (let i = 0; i < stops.length; i += 1) {
    if (!Object.hasOwn(stops, i)) {
      continue;
    }
    const stop = stops[i];
    const nextStop = normalizeSingleStop(stop, clampColors);
    if (!Object.is(nextStop, stop)) {
      if (normalizedArray === undefined) {
        normalizedArray = [];
        normalizedArray.length = stops.length;
        for (let k = 0; k < i; k += 1) {
          if (Object.hasOwn(stops, k)) {
            normalizedArray[k] = stops[k];
          }
        }
      }
      normalizedArray[i] = nextStop;
    } else if (normalizedArray !== undefined) {
      normalizedArray[i] = stop;
    }
  }

  const afterItemNormalization: readonly TStop[] = normalizedArray ?? stops;
  if (!sortStops) {
    return afterItemNormalization;
  }
  return sortComparableStopSegments(kind, afterItemNormalization);
}

export function normalizeGradient<TGradient extends Gradient>(
  gradient: TGradient,
  options?: NormalizeGradientOptions,
): GradientVariantOf<TGradient> {
  if (!isRecord(gradient) || !isGradientKind(gradient.kind)) {
    return gradient as unknown as GradientVariantOf<TGradient>;
  }

  const shouldSortStops = options?.sortStops === true;
  const shouldNormalizeAngles = options?.normalizeAngles !== false;
  const shouldClampColors = options?.clampColors !== false;

  if (gradient.kind === 'linear') {
    const nextDirection = normalizeLinearDirection(gradient.direction, shouldNormalizeAngles);
    const nextStops = normalizeStops('linear', gradient.stops, shouldClampColors, shouldSortStops);
    if (Object.is(nextDirection, gradient.direction) && Object.is(nextStops, gradient.stops)) {
      return gradient as unknown as GradientVariantOf<TGradient>;
    }
    return {
      ...gradient,
      ...(Object.is(nextDirection, gradient.direction) ? {} : { direction: nextDirection }),
      ...(Object.is(nextStops, gradient.stops) ? {} : { stops: nextStops }),
    } as unknown as GradientVariantOf<TGradient>;
  }

  if (gradient.kind === 'radial') {
    const nextSize = normalizeRadialSize(gradient.size);
    const nextPosition = normalizeGradientPosition(gradient.position);
    const nextStops = normalizeStops('radial', gradient.stops, shouldClampColors, shouldSortStops);
    if (
      Object.is(nextSize, gradient.size) &&
      Object.is(nextPosition, gradient.position) &&
      Object.is(nextStops, gradient.stops)
    ) {
      return gradient as unknown as GradientVariantOf<TGradient>;
    }
    return {
      ...gradient,
      ...(Object.is(nextSize, gradient.size) ? {} : { size: nextSize }),
      ...(Object.is(nextPosition, gradient.position) ? {} : { position: nextPosition }),
      ...(Object.is(nextStops, gradient.stops) ? {} : { stops: nextStops }),
    } as unknown as GradientVariantOf<TGradient>;
  }

  const nextAngle =
    gradient.angle === undefined
      ? undefined
      : normalizeAngleValue(gradient.angle, shouldNormalizeAngles);
  const nextPosition = normalizeGradientPosition(gradient.position);
  const nextStops = normalizeStops('conic', gradient.stops, shouldClampColors, shouldSortStops);
  if (
    Object.is(nextAngle, gradient.angle) &&
    Object.is(nextPosition, gradient.position) &&
    Object.is(nextStops, gradient.stops)
  ) {
    return gradient as unknown as GradientVariantOf<TGradient>;
  }
  return {
    ...gradient,
    ...(Object.is(nextAngle, gradient.angle) ? {} : { angle: nextAngle }),
    ...(Object.is(nextPosition, gradient.position) ? {} : { position: nextPosition }),
    ...(Object.is(nextStops, gradient.stops) ? {} : { stops: nextStops }),
  } as unknown as GradientVariantOf<TGradient>;
}
