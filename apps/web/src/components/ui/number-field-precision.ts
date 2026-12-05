/**
 * Pure precision-preservation helpers shared by `UiNumberField.vue` and unit tests.
 * Keeps formatted display rounding (e.g. `maximumFractionDigits: 4` displaying
 * exact `2 * Math.PI rad` as `"6.2832"`) strictly separated from the underlying
 * high-precision domain model value so untouched focus/blur/Enter/Tab interactions
 * never re-commit quantized display text.
 */

export function formatNumberFieldDisplay(
  modelValue: number,
  formatOptions: Intl.NumberFormatOptions,
  locale = 'en-US',
): string {
  return new Intl.NumberFormat(locale, formatOptions).format(modelValue);
}

function normalizeSignedZero(value: number): number {
  return value === 0 ? 0 : value;
}

/**
 * Determines whether raw typed input text in the number field represents a
 * genuine numeric edit distinct from the currently displayed formatted value.
 */
export function isDistinctNumericDraftInput(
  rawText: string,
  formattedDisplayText: string,
): boolean {
  const trimmed = rawText.trim();
  if (trimmed === '' || trimmed === formattedDisplayText) {
    return false;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return false;
  }
  const displayedNum = Number(formattedDisplayText);
  return !Object.is(normalizeSignedZero(parsed), normalizeSignedZero(displayedNum));
}

/**
 * Decides whether a candidate numeric value emitted by Reka UI's `NumberFieldRoot`
 * should be committed back to the domain model.
 *
 * Returns `false` when:
 * - `nextValue` is missing or non-finite
 * - `nextValue` is identical (`Object.is`) to `currentModelValue`
 * - `hasUserInteraction` is `false` AND `nextValue` merely equals the rounded
 *   display representation of `currentModelValue` (e.g. `6.2832` for `2 * Math.PI`,
 *   or `0`/`-0`/`1` for tiny or near-boundary `turn` values)
 */
export function shouldCommitNumberFieldValue(params: {
  readonly nextValue: number | undefined;
  readonly currentModelValue: number;
  readonly formattedDisplayText: string;
  readonly hasUserInteraction: boolean;
}): boolean {
  const { nextValue, currentModelValue, formattedDisplayText, hasUserInteraction } = params;
  if (nextValue === undefined || !Number.isFinite(nextValue)) {
    return false;
  }
  if (Object.is(nextValue, currentModelValue)) {
    return false;
  }
  const displayedNumber = Number(formattedDisplayText);
  if (
    !hasUserInteraction &&
    Object.is(normalizeSignedZero(nextValue), normalizeSignedZero(displayedNumber))
  ) {
    return false;
  }
  return true;
}
