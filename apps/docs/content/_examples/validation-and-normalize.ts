import {
  angle,
  createColorStop,
  createLinearGradient,
  isValidGradient,
  linearAngleDirection,
  normalizeGradient,
  percentage,
  srgb,
  validateGradient,
} from '@gradator/core';

export function runValidationAndNormalizeExample(): {
  readonly warningCodesBefore: readonly string[];
  readonly warningCodesAfterDefault: readonly string[];
  readonly warningCodesAfterSort: readonly string[];
  readonly unknownInputValid: boolean;
  readonly unknownErrorCodes: readonly string[];
} {
  const raw = createLinearGradient({
    id: 'raw-gradient',
    direction: linearAngleDirection(angle(450, 'deg')),
    stops: [
      createColorStop({ id: 's1', color: srgb(300, 0, 0), position: percentage(80) }),
      createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(20) }),
    ],
  });

  // Inspect pre-normalization warnings before calling normalizeGradient()
  const before = validateGradient(raw);

  // Default normalization wraps angles and clamps colors, while preserving stop order for CSS fidelity
  const normalizedDefault = normalizeGradient(raw);
  const afterDefault = validateGradient(normalizedDefault);

  // Opt-in sortStops: true sorts comparable stop segments for editing workflows
  const normalizedSorted = normalizeGradient(raw, { sortStops: true });
  const afterSort = validateGradient(normalizedSorted);

  // validateGradient() safely accepts unknown JSON payloads without throwing
  const untrustedPayload: unknown = {
    id: 'bad-json',
    kind: 'linear',
    repeating: false,
    stops: [
      { id: 'only-one', kind: 'color', color: { space: 'srgb', r: 0, g: 0, b: 0, alpha: 1 } },
    ],
  };
  const unknownCheck = validateGradient(untrustedPayload);

  return {
    warningCodesBefore: before.warnings.map((warning) => warning.code),
    warningCodesAfterDefault: afterDefault.warnings.map((warning) => warning.code),
    warningCodesAfterSort: afterSort.warnings.map((warning) => warning.code),
    unknownInputValid: isValidGradient(untrustedPayload),
    unknownErrorCodes: unknownCheck.errors.map((error) => error.code),
  };
}
