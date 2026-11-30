import {
  isCircleRadialRadiusSize,
  isColorHint,
  isHorizontalPositionEdgeOffset,
  isLinearAngleDirection,
  isLinearGradient,
  isPositionValue,
  isRadialExtentSize,
  isRadialGradient,
  isSrgbColor,
  isVerticalPositionEdgeOffset,
  type Angle,
  type Color,
  type ConicGradient,
  type Gradient,
  type GradientPosition,
  type GradientStop,
  type HorizontalPosition,
  type HorizontalPositionKeywordValue,
  type Length,
  type LengthPercentage,
  type LinearGradient,
  type PositionValue,
  type RadialGradient,
  type RadialSize,
  type StopPosition,
  type VerticalPosition,
  type VerticalPositionKeywordValue,
} from '@gradator/core';
import { formatGradientFunctionName } from './function-name.ts';
import {
  CSS_COLOR_FORMATS,
  DEFAULT_DECLARATION_PROPERTY,
  DEFAULT_SERIALIZE_PRECISION,
  GRADIENT_SERIALIZE_OPTION_ERROR_CODE,
  type CssColorFormat,
  type GradientSerializeOptionError,
} from './serialize-result.ts';

const CSS_COLOR_FORMAT_SET: ReadonlySet<string> = new Set<string>(CSS_COLOR_FORMATS);

/**
 * Safe subset of ASCII CSS property names:
 * - Standard or vendor-prefixed properties: optional single leading `-`,
 *   followed by an ASCII letter and ASCII letters/digits/hyphens
 *   (e.g. `background-image`, `background`, `-webkit-mask-image`).
 * - Custom properties: `--` followed by one or more ASCII letters/digits/underscore/hyphen
 *   (e.g. `--my-gradient`, `--bg_1`).
 */
const SAFE_ASCII_CSS_PROPERTY_PATTERN = /^(?:--[a-zA-Z0-9_-]+|-?[a-zA-Z][a-zA-Z0-9-]*)$/;

export interface ResolvedSerializeGradientOptions {
  readonly colorFormat: CssColorFormat;
  readonly precision: number | null;
  readonly errors: readonly GradientSerializeOptionError[];
}

export interface ResolvedSerializeDeclarationOptions extends ResolvedSerializeGradientOptions {
  readonly property: string;
  readonly includeSemicolon: boolean;
}

interface UnsignedDecimalParts {
  readonly intDigits: string;
  readonly fracDigits: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatUnknown(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return `${value}`;
  }
  if (value === null) {
    return 'null';
  }
  if (value === undefined) {
    return 'undefined';
  }
  if (typeof value === 'symbol') {
    return value.description === undefined ? 'Symbol()' : `Symbol(${value.description})`;
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  return typeof value;
}

function createOptionError(message: string, path: string): GradientSerializeOptionError {
  return {
    severity: 'error',
    code: GRADIENT_SERIALIZE_OPTION_ERROR_CODE,
    message,
    path,
  };
}

function isValidCssColorFormat(value: unknown): value is CssColorFormat {
  return typeof value === 'string' && CSS_COLOR_FORMAT_SET.has(value);
}

function isValidPrecision(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
}

export function isValidCssPropertyName(value: unknown): value is string {
  return typeof value === 'string' && SAFE_ASCII_CSS_PROPERTY_PATTERN.test(value);
}

export function resolveSerializeGradientOptions(
  options: unknown,
): ResolvedSerializeGradientOptions {
  if (options === undefined) {
    return {
      colorFormat: 'modern',
      precision: DEFAULT_SERIALIZE_PRECISION,
      errors: [],
    };
  }

  if (!isRecord(options)) {
    return {
      colorFormat: 'modern',
      precision: DEFAULT_SERIALIZE_PRECISION,
      errors: [
        createOptionError(
          `Serialize options must be a plain object (received ${formatUnknown(options)}).`,
          'options',
        ),
      ],
    };
  }

  const errors: GradientSerializeOptionError[] = [];

  let colorFormat: CssColorFormat = 'modern';
  if (options.colorFormat !== undefined) {
    if (isValidCssColorFormat(options.colorFormat)) {
      colorFormat = options.colorFormat;
    } else {
      errors.push(
        createOptionError(
          `Invalid colorFormat "${formatUnknown(options.colorFormat)}". Expected "modern" or "legacy".`,
          'options.colorFormat',
        ),
      );
    }
  }

  let precision: number | null = DEFAULT_SERIALIZE_PRECISION;
  if (options.precision !== undefined) {
    if (isValidPrecision(options.precision)) {
      precision = options.precision === 0 ? 0 : options.precision;
    } else {
      errors.push(
        createOptionError(
          `Invalid precision "${formatUnknown(options.precision)}". Expected a non-negative safe integer or null.`,
          'options.precision',
        ),
      );
    }
  }

  return { colorFormat, precision, errors };
}

export function resolveSerializeDeclarationOptions(
  options: unknown,
): ResolvedSerializeDeclarationOptions {
  const base = resolveSerializeGradientOptions(options);
  if (options === undefined || !isRecord(options)) {
    return {
      ...base,
      property: DEFAULT_DECLARATION_PROPERTY,
      includeSemicolon: true,
    };
  }

  const errors: GradientSerializeOptionError[] = [...base.errors];

  let property: string = DEFAULT_DECLARATION_PROPERTY;
  if (options.property !== undefined) {
    if (isValidCssPropertyName(options.property)) {
      property = options.property;
    } else {
      errors.push(
        createOptionError(
          `Invalid CSS property name "${formatUnknown(options.property)}". Expected a safe ASCII CSS property name or custom property (--*).`,
          'options.property',
        ),
      );
    }
  }

  let includeSemicolon = true;
  if (options.includeSemicolon !== undefined) {
    if (typeof options.includeSemicolon === 'boolean') {
      includeSemicolon = options.includeSemicolon;
    } else {
      errors.push(
        createOptionError(
          `Invalid includeSemicolon value "${formatUnknown(options.includeSemicolon)}". Expected a boolean.`,
          'options.includeSemicolon',
        ),
      );
    }
  }

  return {
    colorFormat: base.colorFormat,
    precision: base.precision,
    property,
    includeSemicolon,
    errors,
  };
}

function expandUnsignedFiniteToDecimalParts(absValue: number): UnsignedDecimalParts {
  const raw = absValue.toString();
  const expIndex = raw.search(/[eE]/);
  if (expIndex === -1) {
    const dotIndex = raw.indexOf('.');
    if (dotIndex === -1) {
      return { intDigits: raw, fracDigits: '' };
    }
    return {
      intDigits: raw.slice(0, dotIndex),
      fracDigits: raw.slice(dotIndex + 1),
    };
  }

  const mantissa = raw.slice(0, expIndex);
  const exponent = Number(raw.slice(expIndex + 1));
  const dotIndex = mantissa.indexOf('.');
  const digits =
    dotIndex === -1 ? mantissa : mantissa.slice(0, dotIndex) + mantissa.slice(dotIndex + 1);
  const initialIntLen = dotIndex === -1 ? mantissa.length : dotIndex;
  const decimalPos = initialIntLen + exponent;

  if (decimalPos <= 0) {
    return {
      intDigits: '0',
      fracDigits: '0'.repeat(-decimalPos) + digits,
    };
  }
  if (decimalPos >= digits.length) {
    return {
      intDigits: digits + '0'.repeat(decimalPos - digits.length),
      fracDigits: '',
    };
  }
  return {
    intDigits: digits.slice(0, decimalPos),
    fracDigits: digits.slice(decimalPos),
  };
}

function stripTrailingZeros(fracDigits: string): string {
  let end = fracDigits.length;
  while (end > 0 && fracDigits.charCodeAt(end - 1) === 48) {
    end -= 1;
  }
  return end === fracDigits.length ? fracDigits : fracDigits.slice(0, end);
}

function incrementDigitString(digits: string): string {
  let carryIndex = digits.length - 1;
  while (carryIndex >= 0 && digits.charCodeAt(carryIndex) === 57) {
    carryIndex -= 1;
  }
  const trailingZeros = '0'.repeat(digits.length - 1 - carryIndex);
  if (carryIndex < 0) {
    return `1${trailingZeros}`;
  }
  const incrementedChar = String.fromCharCode(digits.charCodeAt(carryIndex) + 1);
  return `${digits.slice(0, carryIndex)}${incrementedChar}${trailingZeros}`;
}

/**
 * Formats a finite number as a plain decimal CSS `<number>` string without
 * scientific notation and without `-0`.
 *
 * When `precision` is `null` or `>= fracDigits.length`, no rounding or padding
 * is performed, preserving original numeric precision in O(fracDigits.length).
 */
export function formatNumber(value: number, precision: number | null): string {
  if (value === 0) {
    return '0';
  }

  const negative = value < 0;
  const { intDigits, fracDigits } = expandUnsignedFiniteToDecimalParts(Math.abs(value));

  if (precision === null || precision >= fracDigits.length) {
    const cleanFrac = stripTrailingZeros(fracDigits);
    if (intDigits === '0' && cleanFrac.length === 0) {
      return '0';
    }
    const prefix = negative ? '-' : '';
    return cleanFrac.length > 0 ? `${prefix}${intDigits}.${cleanFrac}` : `${prefix}${intDigits}`;
  }

  const nextDigitCode = fracDigits.charCodeAt(precision);
  const keptFrac = fracDigits.slice(0, precision);

  let roundedInt = intDigits;
  let roundedFrac = keptFrac;

  if (nextDigitCode >= 53) {
    const incremented = incrementDigitString(intDigits + keptFrac);
    if (precision === 0) {
      roundedInt = incremented;
      roundedFrac = '';
    } else {
      const splitIndex = incremented.length - precision;
      roundedInt = incremented.slice(0, splitIndex);
      roundedFrac = incremented.slice(splitIndex);
    }
  }

  const cleanFrac = stripTrailingZeros(roundedFrac);
  if (roundedInt === '0' && cleanFrac.length === 0) {
    return '0';
  }

  const prefix = negative ? '-' : '';
  return cleanFrac.length > 0 ? `${prefix}${roundedInt}.${cleanFrac}` : `${prefix}${roundedInt}`;
}

function formatAngle(angleValue: Angle, precision: number | null): string {
  return `${formatNumber(angleValue.value, precision)}${angleValue.unit}`;
}

function formatLength(lengthValue: Length, precision: number | null): string {
  return `${formatNumber(lengthValue.value, precision)}${lengthValue.unit}`;
}

function formatLengthPercentage(value: LengthPercentage, precision: number | null): string {
  return `${formatNumber(value.value, precision)}${value.unit}`;
}

function formatStopPosition(position: StopPosition, precision: number | null): string {
  return `${formatNumber(position.value, precision)}${position.unit}`;
}

function formatSimpleHorizontalPosition(
  x: PositionValue | HorizontalPositionKeywordValue,
  precision: number | null,
): string {
  return isPositionValue(x) ? formatLengthPercentage(x.value, precision) : x.keyword;
}

function formatSimpleVerticalPosition(
  y: PositionValue | VerticalPositionKeywordValue,
  precision: number | null,
): string {
  return isPositionValue(y) ? formatLengthPercentage(y.value, precision) : y.keyword;
}

function formatHorizontalPositionAsEdgeOffset(
  x: HorizontalPosition,
  precision: number | null,
): string {
  if (isHorizontalPositionEdgeOffset(x)) {
    return `${x.edge} ${formatLengthPercentage(x.offset, precision)}`;
  }
  if (isPositionValue(x)) {
    return `left ${formatLengthPercentage(x.value, precision)}`;
  }
  switch (x.keyword) {
    case 'left':
      return 'left 0%';
    case 'center':
      return 'left 50%';
    case 'right':
      return 'right 0%';
  }
}

function formatVerticalPositionAsEdgeOffset(y: VerticalPosition, precision: number | null): string {
  if (isVerticalPositionEdgeOffset(y)) {
    return `${y.edge} ${formatLengthPercentage(y.offset, precision)}`;
  }
  if (isPositionValue(y)) {
    return `top ${formatLengthPercentage(y.value, precision)}`;
  }
  switch (y.keyword) {
    case 'top':
      return 'top 0%';
    case 'center':
      return 'top 50%';
    case 'bottom':
      return 'bottom 0%';
  }
}

function formatGradientPosition(position: GradientPosition, precision: number | null): string {
  if (isHorizontalPositionEdgeOffset(position.x) || isVerticalPositionEdgeOffset(position.y)) {
    return `${formatHorizontalPositionAsEdgeOffset(position.x, precision)} ${formatVerticalPositionAsEdgeOffset(position.y, precision)}`;
  }
  return `${formatSimpleHorizontalPosition(position.x, precision)} ${formatSimpleVerticalPosition(position.y, precision)}`;
}

function formatColor(color: Color, colorFormat: CssColorFormat, precision: number | null): string {
  const formattedAlpha = formatNumber(color.alpha, precision);
  const omitAlpha = formattedAlpha === '1';

  if (isSrgbColor(color)) {
    const r = formatNumber(color.r, precision);
    const g = formatNumber(color.g, precision);
    const b = formatNumber(color.b, precision);

    if (colorFormat === 'legacy') {
      return omitAlpha ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${formattedAlpha})`;
    }
    return omitAlpha ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${formattedAlpha})`;
  }

  const h = formatNumber(color.h, precision);
  const s = formatNumber(color.s, precision);
  const l = formatNumber(color.l, precision);

  if (colorFormat === 'legacy') {
    return omitAlpha ? `hsl(${h}, ${s}%, ${l}%)` : `hsla(${h}, ${s}%, ${l}%, ${formattedAlpha})`;
  }
  return omitAlpha ? `hsl(${h} ${s}% ${l}%)` : `hsl(${h} ${s}% ${l}% / ${formattedAlpha})`;
}

function formatLinearPrelude(
  gradient: LinearGradient,
  precision: number | null,
): string | undefined {
  if (gradient.direction === undefined) {
    return undefined;
  }
  if (isLinearAngleDirection(gradient.direction)) {
    return formatAngle(gradient.direction.angle, precision);
  }
  return `to ${gradient.direction.to}`;
}

function formatRadialSize(size: RadialSize, precision: number | null): string {
  if (isRadialExtentSize(size)) {
    return size.extent;
  }
  if (isCircleRadialRadiusSize(size)) {
    return formatLength(size.radius, precision);
  }
  return `${formatLengthPercentage(size.x, precision)} ${formatLengthPercentage(size.y, precision)}`;
}

function formatRadialPrelude(
  gradient: RadialGradient,
  precision: number | null,
): string | undefined {
  const parts: string[] = [];
  if (gradient.shape !== undefined) {
    parts.push(gradient.shape);
  }
  if (gradient.size !== undefined) {
    parts.push(formatRadialSize(gradient.size, precision));
  }
  if (gradient.position !== undefined) {
    parts.push(`at ${formatGradientPosition(gradient.position, precision)}`);
  }
  return parts.length > 0 ? parts.join(' ') : undefined;
}

function formatConicPrelude(gradient: ConicGradient, precision: number | null): string | undefined {
  const parts: string[] = [];
  if (gradient.angle !== undefined) {
    parts.push(`from ${formatAngle(gradient.angle, precision)}`);
  }
  if (gradient.position !== undefined) {
    parts.push(`at ${formatGradientPosition(gradient.position, precision)}`);
  }
  return parts.length > 0 ? parts.join(' ') : undefined;
}

function formatStop(
  stop: GradientStop,
  colorFormat: CssColorFormat,
  precision: number | null,
): string {
  if (isColorHint(stop)) {
    return formatStopPosition(stop.position, precision);
  }
  const formattedColor = formatColor(stop.color, colorFormat, precision);
  if (stop.position === undefined) {
    return formattedColor;
  }
  return `${formattedColor} ${formatStopPosition(stop.position, precision)}`;
}

export function formatValidatedGradient(
  gradient: Gradient,
  colorFormat: CssColorFormat,
  precision: number | null,
): string {
  const functionName = formatGradientFunctionName(gradient.kind, gradient.repeating);
  const prelude = isLinearGradient(gradient)
    ? formatLinearPrelude(gradient, precision)
    : isRadialGradient(gradient)
      ? formatRadialPrelude(gradient, precision)
      : formatConicPrelude(gradient, precision);

  const args: string[] = [];
  if (prelude !== undefined) {
    args.push(prelude);
  }
  for (const stop of gradient.stops) {
    args.push(formatStop(stop, colorFormat, precision));
  }

  return `${functionName}(${args.join(', ')})`;
}
