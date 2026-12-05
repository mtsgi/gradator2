import { describe, expect, it } from 'vitest';
import { TWO_PI, isConicPositionInRange } from '../../lib/conic-geometry.ts';
import { angle } from '@gradator/core';
import {
  formatNumberFieldDisplay,
  isDistinctNumericDraftInput,
  shouldCommitNumberFieldValue,
} from './number-field-precision.ts';

describe('number-field-precision', () => {
  const conicRadFormat: Intl.NumberFormatOptions = {
    useGrouping: false,
    maximumFractionDigits: 4,
  };

  it('prevents untouched display rounding (6.2832) from re-committing over exact 2π rad', () => {
    const formatted = formatNumberFieldDisplay(TWO_PI, conicRadFormat);
    expect(formatted).toBe('6.2832');
    // Verify why separating display vs model precision is critical:
    expect(isConicPositionInRange(angle(TWO_PI, 'rad'))).toBe(true);
    expect(isConicPositionInRange(angle(Number(formatted), 'rad'))).toBe(false);

    // Focus -> Enter / Tab / blur without editing emits rounded 6.2832 with hasUserInteraction=false -> MUST NOT commit
    expect(
      shouldCommitNumberFieldValue({
        nextValue: 6.2832,
        currentModelValue: TWO_PI,
        formattedDisplayText: formatted,
        hasUserInteraction: false,
      }),
    ).toBe(false);

    // Invalid keystrokes or unchanged text must NOT mark as a genuine edit
    expect(isDistinctNumericDraftInput('', formatted)).toBe(false);
    expect(isDistinctNumericDraftInput('abc', formatted)).toBe(false);
    expect(isDistinctNumericDraftInput('6.2832', formatted)).toBe(false);
    expect(isDistinctNumericDraftInput('  6.28320  ', formatted)).toBe(false);

    // Genuine user numeric edit (e.g. typing 3.14 or stepping via ArrowUp/button) MUST commit
    expect(isDistinctNumericDraftInput('3.14', formatted)).toBe(true);
    expect(
      shouldCommitNumberFieldValue({
        nextValue: 3.14,
        currentModelValue: TWO_PI,
        formattedDisplayText: formatted,
        hasUserInteraction: true,
      }),
    ).toBe(true);

    // Stepping via +/- or ArrowUp sets hasUserInteraction=true and commits cleanly
    expect(
      shouldCommitNumberFieldValue({
        nextValue: TWO_PI + 0.05,
        currentModelValue: TWO_PI,
        formattedDisplayText: formatted,
        hasUserInteraction: true,
      }),
    ).toBe(true);

    // Identical model value or non-finite candidate never commits
    expect(
      shouldCommitNumberFieldValue({
        nextValue: TWO_PI,
        currentModelValue: TWO_PI,
        formattedDisplayText: formatted,
        hasUserInteraction: true,
      }),
    ).toBe(false);
    expect(
      shouldCommitNumberFieldValue({
        nextValue: Number.NaN,
        currentModelValue: TWO_PI,
        formattedDisplayText: formatted,
        hasUserInteraction: true,
      }),
    ).toBe(false);
  });

  it('prevents untouched rounded display text ("0", "-0", "1") from overwriting tiny, near-full, or out-of-range turn values', () => {
    const cases: readonly {
      readonly modelValue: number;
      readonly expectedDisplay: string;
      readonly emittedOnBlur: readonly number[];
    }[] = [
      { modelValue: 0.00001, expectedDisplay: '0', emittedOnBlur: [0] },
      { modelValue: -0.00001, expectedDisplay: '-0', emittedOnBlur: [0, -0] },
      { modelValue: 0.99999, expectedDisplay: '1', emittedOnBlur: [1] },
      { modelValue: 1.00001, expectedDisplay: '1', emittedOnBlur: [1] },
      { modelValue: 359.999 / 360, expectedDisplay: '1', emittedOnBlur: [1] },
    ];

    for (const entry of cases) {
      const formatted = formatNumberFieldDisplay(entry.modelValue, conicRadFormat);
      expect(formatted).toBe(entry.expectedDisplay);
      expect(isDistinctNumericDraftInput(formatted, formatted)).toBe(false);
      for (const candidate of entry.emittedOnBlur) {
        expect(
          shouldCommitNumberFieldValue({
            nextValue: candidate,
            currentModelValue: entry.modelValue,
            formattedDisplayText: formatted,
            hasUserInteraction: false,
          }),
        ).toBe(false);
      }
    }
  });
});
