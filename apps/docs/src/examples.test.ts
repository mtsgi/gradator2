import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runEditingOperationsExample } from '../content/_examples/editing-operations.ts';
import { runGradientModelsExample } from '../content/_examples/gradient-models.ts';
import { runParserAndDiagnosticsExample } from '../content/_examples/parser-and-diagnostics.ts';
import { runQuickstart } from '../content/_examples/quickstart.ts';
import { runRepeatingAndHintsExample } from '../content/_examples/repeating-and-hints.ts';
import { runSerializerOptionsExample } from '../content/_examples/serializer-options.ts';
import { runValidationAndNormalizeExample } from '../content/_examples/validation-and-normalize.ts';

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const EXAMPLES_DIR = path.resolve(CURRENT_DIR, '../content/_examples');

describe('shared documentation TypeScript examples', () => {
  it('executes every .ts example file under content/_examples/', () => {
    const files = readdirSync(EXAMPLES_DIR)
      .filter((name) => name.endsWith('.ts'))
      .sort();

    expect(files).toEqual([
      'editing-operations.ts',
      'gradient-models.ts',
      'parser-and-diagnostics.ts',
      'quickstart.ts',
      'repeating-and-hints.ts',
      'serializer-options.ts',
      'validation-and-normalize.ts',
    ]);
  });

  it('verifies quickstart.ts output and semantic round-trip', () => {
    const result = runQuickstart();
    expect(result.css).toBe(
      'linear-gradient(135deg, rgb(56 189 248) 0%, hsl(239 89% 74%) 50%, rgb(236 72 153) 100%)',
    );
    expect(result.declaration).toBe(`background-image: ${result.css};`);
    expect(result.roundTrippedCss).toBe(result.css);
  });

  it('verifies gradient-models.ts across linear, radial circle/ellipse, and conic', () => {
    const result = runGradientModelsExample();
    expect(result.linearCss).toBe(
      'linear-gradient(to top right, rgb(15 23 42), rgb(99 102 241) 100%)',
    );
    expect(result.radialCircleCss).toBe(
      'radial-gradient(circle 160px at right 24px top 0%, rgb(129 140 248 / 0.9) 0%, rgb(17 19 24 / 0) 100%)',
    );
    expect(result.radialEllipseCss).toBe(
      'radial-gradient(ellipse 70% 120px, hsl(199 89% 48%) 0%, hsl(262 83% 58%) 100%)',
    );
    expect(result.conicCss).toBe(
      'conic-gradient(from 0.25turn at 50% 50%, rgb(56 189 248) 0deg, rgb(129 140 248) 50%, rgb(236 72 153) 360deg)',
    );
  });

  it('verifies repeating-and-hints.ts for repeating linear/conic and mixed units with ColorHint', () => {
    const result = runRepeatingAndHintsExample();
    expect(result.repeatingStripeCss).toBe(
      'repeating-linear-gradient(45deg, rgb(99 102 241) 0px, rgb(99 102 241) 16px, rgb(35 38 44) 16px, rgb(35 38 44) 32px)',
    );
    expect(result.mixedUnitsWithHintCss).toBe(
      'linear-gradient(90deg, rgb(56 189 248) 24px, 35%, rgb(236 72 153) 100%)',
    );
    expect(result.repeatingConicCss).toBe(
      'repeating-conic-gradient(rgb(129 140 248) 0deg, rgb(129 140 248) 15deg, rgb(23 25 30) 15deg, rgb(23 25 30) 30deg)',
    );
  });

  it('verifies editing-operations.ts immutability, no-op identity, and kind conversion', () => {
    const result = runEditingOperationsExample();
    expect(result.stopIdsAfterEdit).toEqual(['s1', 's-mid-copy', 's2']);
    expect(result.noOpPreservedReference).toBe(true);
    expect(result.convertedLinearCss).toBe(
      'repeating-linear-gradient(rgb(56 189 248) 0%, rgb(129 140 248) 50%, rgb(236 72 153) 100%)',
    );
  });

  it('verifies validation-and-normalize.ts diagnostics before and after normalization', () => {
    const result = runValidationAndNormalizeExample();
    expect(result.warningCodesBefore).toEqual([
      'UNNORMALIZED_ANGLE',
      'COLOR_CHANNEL_OUT_OF_RANGE',
      'UNORDERED_STOPS',
    ]);
    expect(result.warningCodesAfterDefault).toEqual(['UNORDERED_STOPS']);
    expect(result.warningCodesAfterSort).toEqual([]);
    expect(result.unknownInputValid).toBe(false);
    expect(result.unknownErrorCodes).toContain('INSUFFICIENT_COLOR_STOPS');
  });

  it('verifies serializer-options.ts modern/legacy formats, precision, and declarations', () => {
    const result = runSerializerOptionsExample();
    expect(result.modernCss).toBe(
      'linear-gradient(135.125deg, rgb(56 189 248 / 0.85) 0%, hsl(239 89% 74% / 0.75) 100%)',
    );
    expect(result.legacyRoundedCss).toBe(
      'linear-gradient(135.1deg, rgba(56, 189, 248, 0.9) 0%, hsla(239, 89%, 74%, 0.8) 100%)',
    );
    expect(result.declarationCss).toBe(`background: ${result.modernCss};`);
    expect(result.customPropertyNoSemicolon).toBe(`--hero-surface: ${result.modernCss}`);
  });

  it('verifies parser-and-diagnostics.ts double-position, declaration, warnings, and UNSUPPORTED_SYNTAX', () => {
    const result = runParserAndDiagnosticsExample();
    expect(result.expandedStopCount).toBe(4);
    expect(result.serializedFromDoublePos).toBe(
      'linear-gradient(135deg, rgb(56 189 248) 0%, rgb(56 189 248) 25%, 50%, hsl(306 80% 60%) 100%)',
    );
    expect(result.declarationProperty).toBe('--Hero-Bg');
    expect(result.declarationImportant).toBe(true);
    expect(result.clampedWarningCodes).toEqual(['COLOR_CHANNEL_CLAMPED', 'COLOR_CHANNEL_CLAMPED']);
    expect(result.unsupportedErrorCode).toBe('UNSUPPORTED_SYNTAX');
    expect(result.unsupportedHasSpan).toBe(true);
  });
});
