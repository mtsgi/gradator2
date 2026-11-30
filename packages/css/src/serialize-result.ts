import type { GradientValidationError, GradientValidationWarning } from '@gradator/core';

export const CSS_COLOR_FORMATS = ['modern', 'legacy'] as const;

export type CssColorFormat = (typeof CSS_COLOR_FORMATS)[number];

export const DEFAULT_SERIALIZE_PRECISION: null = null;

export const DEFAULT_DECLARATION_PROPERTY = 'background-image' as const;

export const GRADIENT_SERIALIZE_OPTION_ERROR_CODE = 'INVALID_SERIALIZE_OPTION' as const;

export type GradientSerializeOptionErrorCode = typeof GRADIENT_SERIALIZE_OPTION_ERROR_CODE;

export interface SerializeGradientOptions {
  /**
   * Color notation format (`'modern'` for CSS Color 4 space-separated syntax,
   * `'legacy'` for comma-separated `rgb()`/`rgba()`/`hsl()`/`hsla()`; default: `'modern'`).
   */
  readonly colorFormat?: CssColorFormat;
  /**
   * Optional maximum fraction digits for numeric serialization (`0` or a
   * positive safe integer, or `null` to disable rounding; default: `null`).
   *
   * Rounding is disabled by default so tiny stop positions, repeating
   * intervals, and near-opaque alpha values keep their original precision.
   * Explicitly specifying a numeric precision may alter CSS semantics or
   * visual output (such as collapsing stop differences or degenerating a
   * repeating interval).
   */
  readonly precision?: number | null;
}

export interface SerializeDeclarationOptions extends SerializeGradientOptions {
  /**
   * CSS property name or custom property (`--*`) to emit
   * (default: `'background-image'`).
   *
   * Validation checks a safe subset of ASCII CSS property names and does not
   * guarantee that the property exists or accepts `<gradient>` values.
   */
  readonly property?: string;
  /**
   * Whether to append a trailing semicolon (`;`) to the declaration
   * (default: `true`).
   */
  readonly includeSemicolon?: boolean;
}

export interface GradientSerializeOptionError {
  readonly severity: 'error';
  readonly code: GradientSerializeOptionErrorCode;
  readonly message: string;
  readonly path: string;
}

export type GradientSerializeError = GradientValidationError | GradientSerializeOptionError;

export interface GradientSerializeSuccess {
  readonly ok: true;
  readonly css: string;
  readonly warnings: readonly GradientValidationWarning[];
}

export interface GradientSerializeFailure {
  readonly ok: false;
  readonly errors: readonly GradientSerializeError[];
  readonly warnings: readonly GradientValidationWarning[];
}

export type GradientSerializeResult = GradientSerializeSuccess | GradientSerializeFailure;

export function isGradientSerializeSuccess(
  result: GradientSerializeResult,
): result is GradientSerializeSuccess {
  return result.ok;
}

export function isGradientSerializeFailure(
  result: GradientSerializeResult,
): result is GradientSerializeFailure {
  return !result.ok;
}

export function isGradientSerializeOptionError(
  error: GradientSerializeError,
): error is GradientSerializeOptionError {
  return error.code === GRADIENT_SERIALIZE_OPTION_ERROR_CODE;
}
