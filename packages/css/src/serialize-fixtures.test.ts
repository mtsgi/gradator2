import {
  isColorHint,
  isColorStop,
  isHslColor,
  isSrgbColor,
  validateGradient,
  type GradientStop,
} from '@gradator/core';
import { describe, expect, it } from 'vite-plus/test';
import {
  CONIC_GRADIENT_FIXTURES,
  GRADIENT_FIXTURES,
  LINEAR_GRADIENT_FIXTURES,
  PARSER_ROUND_TRIP_MODES,
  RADIAL_GRADIENT_FIXTURES,
  type GradientFixture,
} from '../test/fixtures/index.ts';
import { formatGradientFunctionName } from './function-name.ts';
import { isGradientSerializeSuccess } from './serialize-result.ts';
import { serializeDeclaration, serializeGradient } from './serialize.ts';

interface LegacyCssFixtureCase {
  readonly id: string;
  readonly description: string;
  readonly fixture: GradientFixture;
  readonly expectedLegacyCss: string;
}

interface DeclarationCssFixtureCase {
  readonly id: string;
  readonly description: string;
  readonly fixture: GradientFixture;
  readonly expectedDeclarationCss: string;
}

const LEGACY_FIXTURE_CASES: readonly LegacyCssFixtureCase[] = GRADIENT_FIXTURES.flatMap((fixture) =>
  fixture.serializer?.legacyCss === undefined
    ? []
    : [
        {
          id: fixture.id,
          description: fixture.description,
          fixture,
          expectedLegacyCss: fixture.serializer.legacyCss,
        },
      ],
);

const DECLARATION_FIXTURE_CASES: readonly DeclarationCssFixtureCase[] = GRADIENT_FIXTURES.flatMap(
  (fixture) =>
    fixture.serializer?.declarationCss === undefined
      ? []
      : [
          {
            id: fixture.id,
            description: fixture.description,
            fixture,
            expectedDeclarationCss: fixture.serializer.declarationCss,
          },
        ],
);

/**
 * 共通テストフィクスチャ（`packages/css/test/fixtures/`）の整合性検証および
 * CSS Gradient Serializer の代表ケース回帰テスト。
 *
 * 境界値・網羅マトリクス・警告付きモデル・不正モデル・オプション固有検証は
 * `serialize.test.ts` の責務として分離しています。
 */
describe('shared gradient test fixtures', () => {
  describe('fixture catalog invariants', () => {
    it('aggregates all kind-specific fixture sets with unique IDs and non-empty descriptions', () => {
      expect(GRADIENT_FIXTURES).toHaveLength(
        LINEAR_GRADIENT_FIXTURES.length +
          RADIAL_GRADIENT_FIXTURES.length +
          CONIC_GRADIENT_FIXTURES.length,
      );
      expect(GRADIENT_FIXTURES.length).toBeGreaterThan(0);

      const seenIds = new Set<string>();
      for (const fixture of GRADIENT_FIXTURES) {
        expect(fixture.id.trim().length).toBeGreaterThan(0);
        expect(seenIds.has(fixture.id)).toBe(false);
        seenIds.add(fixture.id);

        expect(fixture.description.trim().length).toBeGreaterThan(0);
        expect(fixture.canonicalCss.trim().length).toBeGreaterThan(0);
        expect(PARSER_ROUND_TRIP_MODES).toContain(fixture.parser.roundTrip);

        const expectedFunctionPrefix = `${formatGradientFunctionName(
          fixture.gradient.kind,
          fixture.gradient.repeating,
        )}(`;
        expect(fixture.canonicalCss.startsWith(expectedFunctionPrefix)).toBe(true);
      }

      const semanticOnlyNotes = GRADIENT_FIXTURES.flatMap((fixture) =>
        fixture.parser.roundTrip === 'semantic-only' ? [fixture.parser.roundTripNote] : [],
      );
      expect(semanticOnlyNotes.length).toBeGreaterThan(0);
      for (const note of semanticOnlyNotes) {
        expect(note.trim().length).toBeGreaterThan(0);
      }
    });

    it('covers all 6 gradient variants, color spaces, alpha states, ColorHint, and round-trip modes', () => {
      const variants = new Set(
        GRADIENT_FIXTURES.map((fixture) =>
          formatGradientFunctionName(fixture.gradient.kind, fixture.gradient.repeating),
        ),
      );
      expect(variants).toEqual(
        new Set([
          'linear-gradient',
          'repeating-linear-gradient',
          'radial-gradient',
          'repeating-radial-gradient',
          'conic-gradient',
          'repeating-conic-gradient',
        ]),
      );

      const roundTripModes = new Set(GRADIENT_FIXTURES.map((fixture) => fixture.parser.roundTrip));
      expect(roundTripModes).toEqual(new Set(['structural-without-ids', 'semantic-only']));

      const allStops: readonly GradientStop[] = GRADIENT_FIXTURES.flatMap<GradientStop>(
        (fixture) => fixture.gradient.stops,
      );
      const allColors = allStops.filter(isColorStop).map((stop) => stop.color);

      expect(allStops.some(isColorHint)).toBe(true);
      expect(allColors.some(isSrgbColor)).toBe(true);
      expect(allColors.some(isHslColor)).toBe(true);
      expect(allColors.some((color) => color.alpha === 1)).toBe(true);
      expect(allColors.some((color) => color.alpha > 0 && color.alpha < 1)).toBe(true);
      expect(allColors.some((color) => color.alpha === 0)).toBe(true);

      expect(LEGACY_FIXTURE_CASES.length).toBeGreaterThan(0);
      expect(DECLARATION_FIXTURE_CASES.length).toBeGreaterThan(0);
    });

    it.each(GRADIENT_FIXTURES)(
      'validates cleanly with zero errors and zero warnings: $id',
      (fixture) => {
        const validation = validateGradient(fixture.gradient);
        expect(validation.valid).toBe(true);
        expect(validation.errors).toEqual([]);
        expect(validation.warnings).toEqual([]);
      },
    );
  });

  describe('serializeGradient regression against canonicalCss', () => {
    it.each(GRADIENT_FIXTURES)('$id: $description', (fixture) => {
      const result = serializeGradient(fixture.gradient);
      expect(isGradientSerializeSuccess(result)).toBe(true);
      if (!result.ok) {
        throw new Error(
          `Fixture "${fixture.id}" failed to serialize: ${JSON.stringify(result.errors)}`,
        );
      }
      expect(result.warnings).toEqual([]);
      expect(result.css).toBe(fixture.canonicalCss);
    });
  });

  describe('serializeGradient regression against serializer.legacyCss', () => {
    it.each(LEGACY_FIXTURE_CASES)(
      '$id (legacy): $description',
      ({ fixture, expectedLegacyCss }) => {
        const result = serializeGradient(fixture.gradient, { colorFormat: 'legacy' });
        expect(isGradientSerializeSuccess(result)).toBe(true);
        if (!result.ok) {
          throw new Error(
            `Fixture "${fixture.id}" failed legacy serialization: ${JSON.stringify(result.errors)}`,
          );
        }
        expect(result.warnings).toEqual([]);
        expect(result.css).toBe(expectedLegacyCss);
      },
    );
  });

  describe('serializeDeclaration regression against serializer.declarationCss', () => {
    it.each(DECLARATION_FIXTURE_CASES)(
      '$id (declaration): $description',
      ({ fixture, expectedDeclarationCss }) => {
        const result = serializeDeclaration(fixture.gradient);
        expect(isGradientSerializeSuccess(result)).toBe(true);
        if (!result.ok) {
          throw new Error(
            `Fixture "${fixture.id}" failed declaration serialization: ${JSON.stringify(result.errors)}`,
          );
        }
        expect(result.warnings).toEqual([]);
        expect(result.css).toBe(expectedDeclarationCss);
      },
    );
  });
});
