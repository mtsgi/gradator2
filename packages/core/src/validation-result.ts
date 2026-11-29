export const GRADIENT_VALIDATION_SEVERITIES = ['error', 'warning'] as const;

export type GradientValidationSeverity = (typeof GRADIENT_VALIDATION_SEVERITIES)[number];

export const GRADIENT_VALIDATION_ERROR_CODES = [
  'INVALID_GRADIENT',
  'INVALID_GRADIENT_ID',
  'INVALID_GRADIENT_KIND',
  'INVALID_REPEATING',
  'INVALID_STOPS',
  'INSUFFICIENT_COLOR_STOPS',
  'INVALID_STOP_ID',
  'DUPLICATE_STOP_ID',
  'INVALID_STOP_KIND',
  'INVALID_COLOR_HINT_PLACEMENT',
  'MISSING_COLOR_HINT_POSITION',
  'NON_FINITE_VALUE',
  'INVALID_UNIT',
  'INCOMPATIBLE_STOP_POSITION',
  'INVALID_COLOR',
  'INVALID_DIRECTION',
  'INVALID_POSITION',
  'INVALID_RADIAL_SHAPE',
  'INVALID_RADIAL_SIZE',
  'INCOMPATIBLE_RADIAL_SIZE',
  'NEGATIVE_RADIAL_SIZE',
] as const;

export type GradientValidationErrorCode = (typeof GRADIENT_VALIDATION_ERROR_CODES)[number];

export const GRADIENT_VALIDATION_WARNING_CODES = [
  'UNORDERED_STOPS',
  'UNNORMALIZED_ANGLE',
  'COLOR_CHANNEL_OUT_OF_RANGE',
  'COLOR_HINT_OUT_OF_RANGE',
  'DEGENERATE_REPEATING_INTERVAL',
] as const;

export type GradientValidationWarningCode = (typeof GRADIENT_VALIDATION_WARNING_CODES)[number];

export type GradientValidationCode = GradientValidationErrorCode | GradientValidationWarningCode;

export const GRADIENT_VALIDATION_CODES: readonly GradientValidationCode[] = [
  ...GRADIENT_VALIDATION_ERROR_CODES,
  ...GRADIENT_VALIDATION_WARNING_CODES,
];

export interface GradientValidationIssueBase {
  readonly message: string;
  readonly path: string;
  readonly stopId?: string;
  readonly index?: number;
}

export interface GradientValidationError extends GradientValidationIssueBase {
  readonly severity: 'error';
  readonly code: GradientValidationErrorCode;
}

export interface GradientValidationWarning extends GradientValidationIssueBase {
  readonly severity: 'warning';
  readonly code: GradientValidationWarningCode;
}

export type GradientValidationIssue = GradientValidationError | GradientValidationWarning;

export interface GradientValidationResult {
  readonly valid: boolean;
  readonly issues: readonly GradientValidationIssue[];
  readonly errors: readonly GradientValidationError[];
  readonly warnings: readonly GradientValidationWarning[];
}

export function isGradientValidationError(
  issue: GradientValidationIssue,
): issue is GradientValidationError {
  return issue.severity === 'error';
}

export function isGradientValidationWarning(
  issue: GradientValidationIssue,
): issue is GradientValidationWarning {
  return issue.severity === 'warning';
}
