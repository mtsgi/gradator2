import { validateGradient } from '@gradator/core';
import { formatGradientFunctionName, parseGradient, serializeGradient } from '@gradator/css';
import { describe, expect, it } from 'vitest';
import { BUILTIN_PRESETS } from './builtin-presets.ts';

describe('builtin-presets', () => {
  it('provides 7 read-only built-in presets covering all 6 CSS gradient functions', () => {
    expect(BUILTIN_PRESETS.length).toBe(7);

    const ids = new Set<string>();
    const coveredFunctions = new Set<string>();

    for (const preset of BUILTIN_PRESETS) {
      expect(preset.readonly).toBe(true);
      expect(preset.id.startsWith('builtin:')).toBe(true);
      expect(ids.has(preset.id)).toBe(false);
      ids.add(preset.id);

      const validation = validateGradient(preset.gradient);
      expect(validation.valid).toBe(true);
      expect(validation.errors).toEqual([]);
      expect(validation.warnings).toEqual([]);

      const serialized = serializeGradient(preset.gradient);
      if (!serialized.ok) {
        throw new Error(`Expected built-in ${preset.id} to serialize cleanly`);
      }
      expect(parseGradient(serialized.css).ok).toBe(true);

      coveredFunctions.add(
        formatGradientFunctionName(preset.gradient.kind, preset.gradient.repeating),
      );
    }

    expect(coveredFunctions).toEqual(
      new Set([
        'linear-gradient',
        'repeating-linear-gradient',
        'radial-gradient',
        'repeating-radial-gradient',
        'conic-gradient',
        'repeating-conic-gradient',
      ]),
    );
  });
});
