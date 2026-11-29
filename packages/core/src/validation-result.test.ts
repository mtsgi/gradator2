import { describe, expect, expectTypeOf, it } from 'vite-plus/test';
import {
  GRADIENT_VALIDATION_CODES,
  GRADIENT_VALIDATION_ERROR_CODES,
  GRADIENT_VALIDATION_SEVERITIES,
  GRADIENT_VALIDATION_WARNING_CODES,
  isGradientValidationError,
  isGradientValidationWarning,
  type GradientValidationCode,
  type GradientValidationError,
  type GradientValidationIssue,
  type GradientValidationWarning,
} from './validation-result.ts';

describe('validation-result', () => {
  it('exposes validation severities and error/warning code constants consistently', () => {
    expect(GRADIENT_VALIDATION_SEVERITIES).toEqual(['error', 'warning']);
    expect(GRADIENT_VALIDATION_ERROR_CODES).toContain('INSUFFICIENT_COLOR_STOPS');
    expect(GRADIENT_VALIDATION_ERROR_CODES).toContain('NEGATIVE_RADIAL_SIZE');
    expect(GRADIENT_VALIDATION_ERROR_CODES).toContain('INCOMPATIBLE_STOP_POSITION');
    expect(GRADIENT_VALIDATION_WARNING_CODES).toEqual([
      'UNORDERED_STOPS',
      'UNNORMALIZED_ANGLE',
      'COLOR_CHANNEL_OUT_OF_RANGE',
      'COLOR_HINT_OUT_OF_RANGE',
      'DEGENERATE_REPEATING_INTERVAL',
    ]);

    expect(GRADIENT_VALIDATION_CODES).toEqual([
      ...GRADIENT_VALIDATION_ERROR_CODES,
      ...GRADIENT_VALIDATION_WARNING_CODES,
    ]);
    expect(new Set(GRADIENT_VALIDATION_CODES).size).toBe(GRADIENT_VALIDATION_CODES.length);

    expectTypeOf(GRADIENT_VALIDATION_CODES).toEqualTypeOf<readonly GradientValidationCode[]>();
  });

  it('narrows GradientValidationIssue via severity type guards', () => {
    const errorIssue: GradientValidationIssue = {
      severity: 'error',
      code: 'INSUFFICIENT_COLOR_STOPS',
      message: 'Gradient requires at least 2 color stops.',
      path: 'stops',
    };
    const warningIssue: GradientValidationIssue = {
      severity: 'warning',
      code: 'UNORDERED_STOPS',
      message: 'Stop precedes an earlier stop.',
      path: 'stops[1].position',
      stopId: 's2',
      index: 1,
    };

    expect(isGradientValidationError(errorIssue)).toBe(true);
    expect(isGradientValidationWarning(errorIssue)).toBe(false);
    expect(isGradientValidationError(warningIssue)).toBe(false);
    expect(isGradientValidationWarning(warningIssue)).toBe(true);

    const inspect = (issue: GradientValidationIssue) => {
      if (isGradientValidationError(issue)) {
        expectTypeOf(issue).toEqualTypeOf<GradientValidationError>();
        return `error:${issue.code}`;
      }
      if (isGradientValidationWarning(issue)) {
        expectTypeOf(issue).toEqualTypeOf<GradientValidationWarning>();
        return `warning:${issue.code}`;
      }
      return '';
    };

    expect(inspect(errorIssue)).toBe('error:INSUFFICIENT_COLOR_STOPS');
    expect(inspect(warningIssue)).toBe('warning:UNORDERED_STOPS');
  });
});
