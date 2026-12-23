import type { Gradient, GradientValidationError, GradientValidationWarning } from '@gradator/core';

export const PARSE_ID_KINDS = ['gradient', 'stop', 'hint'] as const;

export type ParseIdKind = (typeof PARSE_ID_KINDS)[number];

export interface ParseSourceSpan {
  /** 0-based UTF-16 code unit start offset in `source` (inclusive). */
  readonly start: number;
  /** 0-based UTF-16 code unit end offset in `source` (exclusive). */
  readonly end: number;
}

export interface ParseIdContext {
  /** Entity kind receiving the generated ID. */
  readonly kind: ParseIdKind;
  /** 0-based sequence index within `kind` (`gradient` is always `0`). */
  readonly index: number;
  /** 0-based index in the resulting `stops` array (`undefined` for `kind: 'gradient'`). */
  readonly stopIndex?: number;
}

export type ParseIdGenerator = (context: ParseIdContext) => string;

export interface ParseOptions {
  /**
   * Optional custom ID generator for the parsed gradient, color stops, and color hints.
   *
   * When omitted, deterministic IDs are assigned:
   * - gradient: `'gradient-1'`
   * - color stops: `'stop-1'`, `'stop-2'`, ...
   * - color hints: `'hint-1'`, `'hint-2'`, ...
   */
  readonly generateId?: ParseIdGenerator;
}

export const GRADIENT_PARSE_ERROR_CODES = [
  'INVALID_PARSE_INPUT',
  'INVALID_PARSE_OPTION',
  'INPUT_LIMIT_EXCEEDED',
  'SYNTAX_ERROR',
  'UNSUPPORTED_SYNTAX',
  'INVALID_VALUE',
  'INVALID_GENERATED_ID',
  'DUPLICATE_GENERATED_ID',
  'ID_GENERATION_FAILED',
] as const;

export type GradientParseErrorCode = (typeof GRADIENT_PARSE_ERROR_CODES)[number];

export const GRADIENT_PARSE_WARNING_CODES = ['COLOR_CHANNEL_CLAMPED'] as const;

export type GradientParseWarningCode = (typeof GRADIENT_PARSE_WARNING_CODES)[number];

export interface GradientParseError {
  readonly severity: 'error';
  readonly code: GradientParseErrorCode;
  readonly message: string;
  readonly span?: ParseSourceSpan;
  readonly path?: string;
}

export interface GradientParseWarning {
  readonly severity: 'warning';
  readonly code: GradientParseWarningCode;
  readonly message: string;
  readonly span?: ParseSourceSpan;
  readonly path?: string;
}

export type ParseError = GradientParseError | GradientValidationError;

export type ParseWarning = GradientParseWarning | GradientValidationWarning;

export interface ParseGradientSuccess {
  readonly ok: true;
  readonly gradient: Gradient;
  readonly warnings: readonly ParseWarning[];
}

export interface ParseGradientFailure {
  readonly ok: false;
  readonly errors: readonly ParseError[];
  readonly warnings: readonly ParseWarning[];
}

export type ParseGradientResult = ParseGradientSuccess | ParseGradientFailure;

export interface ParseDeclarationSuccess {
  readonly ok: true;
  readonly property: string;
  readonly gradient: Gradient;
  readonly important: boolean;
  readonly warnings: readonly ParseWarning[];
}

export interface ParseDeclarationFailure {
  readonly ok: false;
  readonly errors: readonly ParseError[];
  readonly warnings: readonly ParseWarning[];
}

export type ParseDeclarationResult = ParseDeclarationSuccess | ParseDeclarationFailure;

const GRADIENT_PARSE_ERROR_CODE_SET: ReadonlySet<string> = new Set<string>(
  GRADIENT_PARSE_ERROR_CODES,
);

const GRADIENT_PARSE_WARNING_CODE_SET: ReadonlySet<string> = new Set<string>(
  GRADIENT_PARSE_WARNING_CODES,
);

export function isParseGradientSuccess(
  result: ParseGradientResult,
): result is ParseGradientSuccess {
  return result.ok;
}

export function isParseGradientFailure(
  result: ParseGradientResult,
): result is ParseGradientFailure {
  return !result.ok;
}

export function isParseDeclarationSuccess(
  result: ParseDeclarationResult,
): result is ParseDeclarationSuccess {
  return result.ok;
}

export function isParseDeclarationFailure(
  result: ParseDeclarationResult,
): result is ParseDeclarationFailure {
  return !result.ok;
}

export function isGradientParseError(error: ParseError): error is GradientParseError {
  return GRADIENT_PARSE_ERROR_CODE_SET.has(error.code);
}

export function isGradientParseWarning(warning: ParseWarning): warning is GradientParseWarning {
  return GRADIENT_PARSE_WARNING_CODE_SET.has(warning.code);
}
