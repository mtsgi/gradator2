import { type Gradient, type GradientStop } from '@gradator/core';
import { describe, expect, it } from 'vite-plus/test';
import { GRADIENT_FIXTURES, type GradientFixture } from '../test/fixtures/index.ts';
import { isParseDeclarationSuccess, isParseGradientSuccess } from './parse-result.ts';
import { parseDeclaration, parseGradient } from './parse.ts';
import { isGradientSerializeSuccess } from './serialize-result.ts';
import { serializeDeclaration, serializeGradient } from './serialize.ts';

function stripStopId(stop: GradientStop): Record<string, unknown> {
  if (stop.kind === 'hint') {
    return {
      kind: 'hint',
      position: stop.position,
    };
  }
  return stop.position === undefined
    ? {
        kind: 'color',
        color: stop.color,
      }
    : {
        kind: 'color',
        color: stop.color,
        position: stop.position,
      };
}

function stripGradientIds(gradient: Gradient): Record<string, unknown> {
  const stops = gradient.stops.map(stripStopId);
  if (gradient.kind === 'linear') {
    return {
      kind: gradient.kind,
      repeating: gradient.repeating,
      ...(gradient.direction === undefined ? {} : { direction: gradient.direction }),
      stops,
    };
  }
  if (gradient.kind === 'radial') {
    return {
      kind: gradient.kind,
      repeating: gradient.repeating,
      ...(gradient.shape === undefined ? {} : { shape: gradient.shape }),
      ...(gradient.size === undefined ? {} : { size: gradient.size }),
      ...(gradient.position === undefined ? {} : { position: gradient.position }),
      stops,
    };
  }
  return {
    kind: gradient.kind,
    repeating: gradient.repeating,
    ...(gradient.angle === undefined ? {} : { angle: gradient.angle }),
    ...(gradient.position === undefined ? {} : { position: gradient.position }),
    stops,
  };
}

const STRUCTURAL_FIXTURES: readonly GradientFixture[] = GRADIENT_FIXTURES.filter(
  (f) => f.parser.roundTrip === 'structural-without-ids',
);

const SEMANTIC_ONLY_FIXTURES: readonly GradientFixture[] = GRADIENT_FIXTURES.filter(
  (f) => f.parser.roundTrip === 'semantic-only',
);

const LEGACY_FIXTURES = GRADIENT_FIXTURES.flatMap((fixture) =>
  fixture.serializer?.legacyCss === undefined
    ? []
    : [{ id: fixture.id, fixture, legacyCss: fixture.serializer.legacyCss }],
);

const DECLARATION_FIXTURES = GRADIENT_FIXTURES.flatMap((fixture) =>
  fixture.serializer?.declarationCss === undefined
    ? []
    : [{ id: fixture.id, fixture, declarationCss: fixture.serializer.declarationCss }],
);

describe('CSS Gradient Parser against #8 shared gradient fixtures (23 cases)', () => {
  it('covers all 23 fixtures split across structural-without-ids and semantic-only modes', () => {
    expect(GRADIENT_FIXTURES).toHaveLength(23);
    expect(STRUCTURAL_FIXTURES.length + SEMANTIC_ONLY_FIXTURES.length).toBe(23);
    expect(STRUCTURAL_FIXTURES.length).toBeGreaterThan(0);
    expect(SEMANTIC_ONLY_FIXTURES.length).toBeGreaterThan(0);
  });

  describe('structural-without-ids fixtures: parse(canonicalCss) matches fixture.gradient without IDs', () => {
    it.each(STRUCTURAL_FIXTURES)('$id: $description', (fixture) => {
      const parsed = parseGradient(fixture.canonicalCss);
      expect(isParseGradientSuccess(parsed)).toBe(true);
      if (!parsed.ok) {
        throw new Error(
          `Fixture "${fixture.id}" failed to parse: ${JSON.stringify(parsed.errors)}`,
        );
      }
      expect(parsed.warnings).toEqual([]);
      expect(stripGradientIds(parsed.gradient)).toEqual(stripGradientIds(fixture.gradient));

      // parse -> serialize round-trip
      const serialized = serializeGradient(parsed.gradient);
      expect(isGradientSerializeSuccess(serialized)).toBe(true);
      if (!serialized.ok) {
        throw new Error(`Fixture "${fixture.id}" failed to re-serialize.`);
      }
      expect(serialized.warnings).toEqual([]);
      expect(serialized.css).toBe(fixture.canonicalCss);

      // parse -> serialize -> parse idempotence
      const reparsed = parseGradient(serialized.css);
      expect(isParseGradientSuccess(reparsed)).toBe(true);
      if (!reparsed.ok) {
        throw new Error(`Fixture "${fixture.id}" failed on second parse.`);
      }
      expect(reparsed.gradient).toEqual(parsed.gradient);
    });
  });

  describe('semantic-only fixtures: parse -> serialize and parse -> serialize -> parse semantic round-trip', () => {
    it.each(SEMANTIC_ONLY_FIXTURES)('$id: $description', (fixture) => {
      const parsed = parseGradient(fixture.canonicalCss);
      expect(isParseGradientSuccess(parsed)).toBe(true);
      if (!parsed.ok) {
        throw new Error(
          `Fixture "${fixture.id}" failed to parse: ${JSON.stringify(parsed.errors)}`,
        );
      }
      expect(parsed.warnings).toEqual([]);

      // Structural difference is expected for 4-value expanded <position> in semantic-only fixtures
      expect(stripGradientIds(parsed.gradient)).not.toEqual(stripGradientIds(fixture.gradient));

      // Semantic round-trip: re-serializing produces identical canonical CSS
      const serialized = serializeGradient(parsed.gradient);
      expect(isGradientSerializeSuccess(serialized)).toBe(true);
      if (!serialized.ok) {
        throw new Error(`Fixture "${fixture.id}" failed to re-serialize.`);
      }
      expect(serialized.warnings).toEqual([]);
      expect(serialized.css).toBe(fixture.canonicalCss);

      // parse -> serialize -> parse is structurally identical (including deterministic IDs)
      const reparsed = parseGradient(serialized.css);
      expect(isParseGradientSuccess(reparsed)).toBe(true);
      if (!reparsed.ok) {
        throw new Error(`Fixture "${fixture.id}" failed on second parse.`);
      }
      expect(reparsed.warnings).toEqual([]);
      expect(reparsed.gradient).toEqual(parsed.gradient);
    });
  });

  describe('serializer.legacyCss fixtures: legacy color notation parses to equivalent models', () => {
    it.each(LEGACY_FIXTURES)('$id (legacyCss)', ({ fixture, legacyCss }) => {
      const parsed = parseGradient(legacyCss);
      expect(isParseGradientSuccess(parsed)).toBe(true);
      if (!parsed.ok) {
        throw new Error(
          `Legacy fixture "${fixture.id}" failed to parse: ${JSON.stringify(parsed.errors)}`,
        );
      }
      expect(parsed.warnings).toEqual([]);

      const structuralMatches =
        JSON.stringify(stripGradientIds(parsed.gradient)) ===
        JSON.stringify(stripGradientIds(fixture.gradient));
      expect(structuralMatches).toBe(fixture.parser.roundTrip === 'structural-without-ids');

      const serializedCanonical = serializeGradient(parsed.gradient);
      if (!serializedCanonical.ok) {
        throw new Error(`Failed canonical serialization for "${fixture.id}".`);
      }
      expect(serializedCanonical.css).toBe(fixture.canonicalCss);

      const serializedLegacy = serializeGradient(parsed.gradient, { colorFormat: 'legacy' });
      if (!serializedLegacy.ok) {
        throw new Error(`Failed legacy serialization for "${fixture.id}".`);
      }
      expect(serializedLegacy.css).toBe(legacyCss);
    });
  });

  describe('serializer.declarationCss fixtures: declaration parsing and round-trip', () => {
    it.each(DECLARATION_FIXTURES)('$id (declarationCss)', ({ fixture, declarationCss }) => {
      const parsed = parseDeclaration(declarationCss);
      expect(isParseDeclarationSuccess(parsed)).toBe(true);
      if (!parsed.ok) {
        throw new Error(
          `Declaration fixture "${fixture.id}" failed to parse: ${JSON.stringify(parsed.errors)}`,
        );
      }
      expect(parsed.warnings).toEqual([]);
      expect(parsed.property).toBe('background-image');
      expect(parsed.important).toBe(false);

      const structuralMatches =
        JSON.stringify(stripGradientIds(parsed.gradient)) ===
        JSON.stringify(stripGradientIds(fixture.gradient));
      expect(structuralMatches).toBe(fixture.parser.roundTrip === 'structural-without-ids');

      const serialized = serializeDeclaration(parsed.gradient, { property: parsed.property });
      if (!serialized.ok) {
        throw new Error(`Failed declaration serialization for "${fixture.id}".`);
      }
      expect(serialized.css).toBe(declarationCss);
    });
  });
});
