import { describe, expect, expectTypeOf, it } from 'vite-plus/test';
import { hsl, srgb } from './color.ts';
import {
  circleRadialRadiusSize,
  createConicGradient,
  createLinearGradient,
  createRadialGradient,
  ellipseRadialRadiiSize,
  linearAngleDirection,
  linearSideOrCornerDirection,
  radialExtentSize,
  type Gradient,
  type LinearGradient,
} from './gradient.ts';
import { normalizeGradient } from './normalize.ts';
import {
  gradientPosition,
  horizontalEdgeOffset,
  horizontalKeyword,
  positionValue,
  verticalEdgeOffset,
  verticalKeyword,
} from './position.ts';
import { createColorHint, createColorStop } from './stop.ts';
import { angle, length, percentage } from './units.ts';
import { isValidGradient, validateGradient } from './validate.ts';

describe('validateGradient', () => {
  describe('valid gradients and boolean helper', () => {
    it('accepts valid linear, radial (all 3 shape variants), and conic gradients with zero issues', () => {
      const linear = createLinearGradient({
        id: 'lin-valid',
        direction: linearAngleDirection(angle(135, 'deg')),
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(0) }),
          createColorHint({ id: 'h1', position: percentage(50) }),
          createColorStop({ id: 's2', color: hsl(240, 100, 50, 0.5), position: percentage(100) }),
        ],
      });

      const circleRadial = createRadialGradient({
        id: 'rad-circle',
        shape: 'circle',
        size: circleRadialRadiusSize(length(0, 'px')),
        position: gradientPosition(
          horizontalEdgeOffset('left', length(10, 'px')),
          verticalEdgeOffset('bottom', percentage(25)),
        ),
        stops: [
          createColorStop({ id: 'r1', color: srgb(0, 0, 0) }),
          createColorStop({ id: 'r2', color: srgb(255, 255, 255), position: length(50, 'px') }),
        ],
      });

      const ellipseRadial = createRadialGradient({
        id: 'rad-ellipse',
        shape: 'ellipse',
        size: ellipseRadialRadiiSize(percentage(0), length(120, 'px')),
        position: gradientPosition(positionValue(percentage(50)), verticalKeyword('center')),
        stops: [
          createColorStop({ id: 'e1', color: srgb(255, 255, 255), position: percentage(0) }),
          createColorStop({ id: 'e2', color: srgb(0, 0, 0), position: percentage(100) }),
        ],
      });

      const unspecifiedRadial = createRadialGradient({
        id: 'rad-unspecified',
        size: radialExtentSize('closest-side'),
        stops: [
          createColorStop({ id: 'u1', color: srgb(255, 0, 0) }),
          createColorStop({ id: 'u2', color: srgb(0, 0, 255) }),
        ],
      });

      const conic = createConicGradient({
        id: 'conic-valid',
        angle: angle(0, 'turn'),
        position: gradientPosition(horizontalKeyword('center'), verticalKeyword('top')),
        stops: [
          createColorStop({ id: 'c1', color: hsl(0, 100, 50), position: angle(0, 'deg') }),
          createColorStop({ id: 'c2', color: hsl(180, 100, 50), position: angle(360, 'deg') }),
        ],
      });

      for (const candidate of [linear, circleRadial, ellipseRadial, unspecifiedRadial, conic]) {
        const result = validateGradient(candidate);
        expect(result.valid).toBe(true);
        expect(result.issues).toEqual([]);
        expect(result.errors).toEqual([]);
        expect(result.warnings).toEqual([]);
        expect(isValidGradient(candidate)).toBe(true);
      }

      // isValidGradient returns boolean (not a type guard) so false branch does NOT narrow Gradient to never
      expectTypeOf(isValidGradient).toEqualTypeOf<(gradient: unknown) => boolean>();
      const invalidLinear: LinearGradient = createLinearGradient({
        id: 'lin-one-stop',
        stops: [createColorStop({ id: 'only', color: srgb(255, 0, 0) })],
      });
      const asGradient = (g: Gradient): Gradient => g;
      const invalidUnion = asGradient(invalidLinear);
      const falseBranchId = (() => {
        if (!isValidGradient(invalidLinear)) {
          expectTypeOf(invalidLinear).toEqualTypeOf<LinearGradient>();
          return invalidLinear.id;
        }
        return undefined;
      })();
      expect(falseBranchId).toBe('lin-one-stop');

      const falseUnionKind = (() => {
        if (!isValidGradient(invalidUnion)) {
          expectTypeOf(invalidUnion).toEqualTypeOf<Gradient>();
          return invalidUnion.kind;
        }
        return undefined;
      })();
      expect(falseUnionKind).toBe('linear');
    });

    it('does not warn on valid CSS patterns: mixed units, out-of-0..100% stops, hard stops, -0, and repeating radial with explicit size', () => {
      const mixedUnits = createLinearGradient({
        id: 'mixed',
        direction: linearSideOrCornerDirection('top right'),
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: length(20, 'px') }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(80) }),
        ],
      });
      expect(validateGradient(mixedUnits).issues).toEqual([]);

      const outOfBoundsStops = createLinearGradient({
        id: 'oob-stops',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(-20) }),
          createColorStop({ id: 's2', color: srgb(0, 255, 0), position: percentage(50) }),
          createColorStop({ id: 's3', color: srgb(0, 0, 255), position: percentage(50) }),
          createColorStop({ id: 's4', color: srgb(255, 255, 0), position: percentage(120) }),
        ],
      });
      expect(validateGradient(outOfBoundsStops).issues).toEqual([]);

      // Negative zero is equal to 0 and produces neither error nor warning
      const negZero = createLinearGradient({
        id: 'neg-zero',
        direction: linearAngleDirection(angle(-0, 'deg')),
        stops: [
          createColorStop({ id: 's1', color: srgb(-0, 0, 0, -0), position: percentage(-0) }),
          createColorStop({ id: 's2', color: hsl(-0, 50, 50), position: percentage(100) }),
        ],
      });
      expect(validateGradient(negZero).issues).toEqual([]);

      // Repeating radial with omitted positions and explicit radius repeats every 50px
      const repeatingRadial = createRadialGradient({
        id: 'rep-rad',
        repeating: true,
        shape: 'circle',
        size: circleRadialRadiusSize(length(50, 'px')),
        stops: [
          createColorStop({ id: 'r1', color: srgb(255, 0, 0) }),
          createColorStop({ id: 'r2', color: srgb(0, 0, 255) }),
        ],
      });
      expect(validateGradient(repeatingRadial).issues).toEqual([]);
    });
  });

  describe('unknown, null, sparse array, and malformed nested inputs (never throws)', () => {
    it('rejects non-object, null, primitive, array, and function inputs cleanly', () => {
      const badInputs: unknown[] = [null, undefined, 0, 'linear', true, [], () => {}];
      for (const bad of badInputs) {
        const result = validateGradient(bad);
        expect(result.valid).toBe(false);
        expect(result.errors.map((e) => e.code)).toEqual(['INVALID_GRADIENT']);
        expect(result.errors[0].path).toBe('');
        expect(isValidGradient(bad)).toBe(false);
      }
    });

    it('rejects top-level invalid id, kind, repeating, and non-array stops', () => {
      const result = validateGradient({
        id: '   ',
        kind: 'mesh',
        repeating: 'yes',
        stops: null,
      });
      expect(result.valid).toBe(false);
      expect(result.errors.map((e) => e.code)).toEqual([
        'INVALID_GRADIENT_ID',
        'INVALID_GRADIENT_KIND',
        'INVALID_REPEATING',
        'INVALID_STOPS',
      ]);
      expect(isValidGradient({ id: ' ', kind: 'mesh', repeating: 'yes', stops: null })).toBe(false);

      // Non-stringifiable values like Symbol and Object.create(null) must not throw when formatting errors
      const nonStringifiable = validateGradient({
        id: Symbol('bad-id'),
        kind: Object.create(null),
        repeating: false,
        stops: [],
      });
      expect(nonStringifiable.valid).toBe(false);
      expect(nonStringifiable.errors.map((e) => e.code)).toEqual([
        'INVALID_GRADIENT_ID',
        'INVALID_GRADIENT_KIND',
        'INSUFFICIENT_COLOR_STOPS',
      ]);
    });

    it('handles sparse arrays and null/malformed nested fields without throwing', () => {
      const s1 = createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(0) });
      const s2 = createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(100) });

      // Sparse array with a hole
      const sparseStops: unknown[] = [];
      sparseStops.length = 3;
      sparseStops[0] = s1;
      sparseStops[2] = s2;
      const sparseResult = validateGradient({
        kind: 'linear',
        id: 'sparse',
        repeating: false,
        stops: sparseStops,
      });
      expect(sparseResult.valid).toBe(false);
      expect(sparseResult.errors).toEqual([
        expect.objectContaining({ code: 'INVALID_STOPS', path: 'stops[1]', index: 1 }),
      ]);
      expect(
        isValidGradient({ kind: 'linear', id: 'sparse', repeating: false, stops: sparseStops }),
      ).toBe(false);

      // Entirely empty sparse array of length 2
      const allHoles: unknown[] = [];
      allHoles.length = 2;
      const holesResult = validateGradient({
        kind: 'linear',
        id: 'all-holes',
        repeating: false,
        stops: allHoles,
      });
      expect(holesResult.valid).toBe(false);
      expect(holesResult.errors.map((e) => e.code)).toEqual([
        'INVALID_STOPS',
        'INVALID_STOPS',
        'INSUFFICIENT_COLOR_STOPS',
      ]);

      // Null nested structures
      const nullNested = validateGradient({
        kind: 'linear',
        id: 'null-nested',
        repeating: false,
        direction: null,
        stops: [
          null,
          { kind: 'color', id: 'c1', color: null, position: null },
          { kind: 'color', id: 'c2', color: { space: 'srgb', r: null, g: 0, b: 0, alpha: 1 } },
        ],
      });
      expect(nullNested.valid).toBe(false);
      expect(nullNested.errors.map((e) => [e.code, e.path])).toEqual([
        ['INVALID_DIRECTION', 'direction'],
        ['INVALID_STOPS', 'stops[0]'],
        ['INVALID_COLOR', 'stops[1].color'],
        ['INVALID_UNIT', 'stops[1].position'],
        ['NON_FINITE_VALUE', 'stops[2].color.r'],
      ]);
      expect(isValidGradient(nullNested)).toBe(false);

      // Object.create(null) plain record is handled safely
      const nullProto = Object.assign(Object.create(null), {
        kind: 'linear',
        id: 'null-proto',
        repeating: false,
        stops: [s1, s2],
      });
      expect(isValidGradient(nullProto)).toBe(true);
    });
  });

  describe('required stop count, stop IDs, ColorHint placement, and non-finite/unit errors', () => {
    it('enforces at least 2 ColorStops (excluding ColorHints) and valid unique stop IDs', () => {
      const zeroStops = createLinearGradient({ id: 'g0', stops: [] });
      expect(validateGradient(zeroStops).errors.map((e) => e.code)).toEqual([
        'INSUFFICIENT_COLOR_STOPS',
      ]);

      const oneStop = createLinearGradient({
        id: 'g1',
        stops: [createColorStop({ id: 's1', color: srgb(255, 0, 0) })],
      });
      expect(validateGradient(oneStop).errors.map((e) => e.code)).toEqual([
        'INSUFFICIENT_COLOR_STOPS',
      ]);

      // 1 color stop + 1 color hint still has < 2 color stops AND invalid hint placement
      const oneColorOneHint = createLinearGradient({
        id: 'g1h',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
          createColorHint({ id: 'h1', position: percentage(50) }),
        ],
      });
      expect(validateGradient(oneColorOneHint).errors.map((e) => e.code)).toEqual([
        'INVALID_COLOR_HINT_PLACEMENT',
        'INSUFFICIENT_COLOR_STOPS',
      ]);

      // Duplicate & blank stop IDs
      const badIds = createLinearGradient({
        id: 'bad-ids',
        stops: [
          createColorStop({ id: '  ', color: srgb(255, 0, 0) }),
          createColorStop({ id: 'dup', color: srgb(0, 255, 0) }),
          createColorStop({ id: 'dup', color: srgb(0, 0, 255) }),
        ],
      });
      expect(validateGradient(badIds).errors).toEqual([
        expect.objectContaining({ code: 'INVALID_STOP_ID', path: 'stops[0].id', index: 0 }),
        expect.objectContaining({
          code: 'DUPLICATE_STOP_ID',
          path: 'stops[2].id',
          stopId: 'dup',
          index: 2,
        }),
      ]);
    });

    it('detects leading, trailing, consecutive, and position-less ColorHints', () => {
      const leading = createLinearGradient({
        id: 'hint-lead',
        stops: [
          createColorHint({ id: 'h0', position: percentage(10) }),
          createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
        ],
      });
      expect(validateGradient(leading).errors).toEqual([
        expect.objectContaining({
          code: 'INVALID_COLOR_HINT_PLACEMENT',
          path: 'stops[0]',
          stopId: 'h0',
          index: 0,
        }),
      ]);

      const trailing = createLinearGradient({
        id: 'hint-trail',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
          createColorHint({ id: 'h2', position: percentage(90) }),
        ],
      });
      expect(validateGradient(trailing).errors).toEqual([
        expect.objectContaining({
          code: 'INVALID_COLOR_HINT_PLACEMENT',
          path: 'stops[2]',
          stopId: 'h2',
          index: 2,
        }),
      ]);

      const consecutive = createLinearGradient({
        id: 'hint-consec',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(0) }),
          createColorHint({ id: 'h1', position: percentage(30) }),
          createColorHint({ id: 'h2', position: percentage(60) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(100) }),
        ],
      });
      expect(validateGradient(consecutive).errors).toEqual([
        expect.objectContaining({
          code: 'INVALID_COLOR_HINT_PLACEMENT',
          path: 'stops[2]',
          stopId: 'h2',
          index: 2,
        }),
      ]);

      const missingPosHint = validateGradient({
        kind: 'linear',
        id: 'hint-no-pos',
        repeating: false,
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
          { kind: 'hint', id: 'h1' },
          createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
        ],
      });
      expect(missingPosHint.errors).toEqual([
        expect.objectContaining({
          code: 'MISSING_COLOR_HINT_POSITION',
          path: 'stops[1].position',
          stopId: 'h1',
          index: 1,
        }),
      ]);
    });

    it('detects invalid units, incompatible stop positions, invalid stop kind, invalid colors, and non-finite values', () => {
      const linearWithAngle = validateGradient({
        kind: 'linear',
        id: 'lin-angle-stop',
        repeating: false,
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: angle(45, 'deg') }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(100) }),
        ],
      });
      expect(linearWithAngle.errors).toEqual([
        expect.objectContaining({
          code: 'INCOMPATIBLE_STOP_POSITION',
          path: 'stops[0].position',
          stopId: 's1',
        }),
      ]);

      const conicWithLength = validateGradient({
        kind: 'conic',
        id: 'conic-len-stop',
        repeating: false,
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: length(20, 'px') }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: angle(180, 'deg') }),
        ],
      });
      expect(conicWithLength.errors).toEqual([
        expect.objectContaining({
          code: 'INCOMPATIBLE_STOP_POSITION',
          path: 'stops[0].position',
          stopId: 's1',
        }),
      ]);

      const unknownUnitAndNonFinite = validateGradient({
        kind: 'linear',
        id: 'bad-unit-nan',
        repeating: false,
        stops: [
          {
            kind: 'color',
            id: 's1',
            color: { space: 'oklch', l: 0.5, c: 0.1, h: 120, alpha: 1 },
            position: { value: Number.NaN, unit: 'ch' },
          },
          {
            kind: 'color',
            id: 's2',
            color: srgb(Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, Number.NaN),
            position: percentage(Number.POSITIVE_INFINITY),
          },
          {
            kind: 'unknown',
            id: 's3',
          },
        ],
      });
      expect(unknownUnitAndNonFinite.errors.map((e) => [e.code, e.path])).toEqual([
        ['INVALID_COLOR', 'stops[0].color'],
        ['INVALID_UNIT', 'stops[0].position'],
        ['NON_FINITE_VALUE', 'stops[0].position'],
        ['NON_FINITE_VALUE', 'stops[1].color.r'],
        ['NON_FINITE_VALUE', 'stops[1].color.g'],
        ['NON_FINITE_VALUE', 'stops[1].color.alpha'],
        ['NON_FINITE_VALUE', 'stops[1].position'],
        ['INVALID_STOP_KIND', 'stops[2].kind'],
      ]);
    });
  });

  describe('kind-specific geometry constraints', () => {
    it('validates linear direction errors', () => {
      const badDir = validateGradient({
        kind: 'linear',
        id: 'bad-dir',
        repeating: false,
        direction: { kind: 'side-or-corner', to: 'diagonal' },
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
        ],
      });
      expect(badDir.errors.map((e) => [e.code, e.path])).toEqual([
        ['INVALID_DIRECTION', 'direction.to'],
      ]);

      const badDirAngle = validateGradient({
        kind: 'linear',
        id: 'bad-dir-angle',
        repeating: false,
        direction: { kind: 'angle', angle: { value: Number.NaN, unit: 'px' } },
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
        ],
      });
      expect(badDirAngle.errors.map((e) => [e.code, e.path])).toEqual([
        ['INVALID_UNIT', 'direction.angle'],
        ['NON_FINITE_VALUE', 'direction.angle'],
      ]);
    });

    it('validates radial shape/size compatibility, negative radii, and position constraints', () => {
      const baseStops = [
        createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
        createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
      ];

      // circle + radii -> INCOMPATIBLE_RADIAL_SIZE
      const circleWithRadii = validateGradient({
        kind: 'radial',
        id: 'r1',
        repeating: false,
        shape: 'circle',
        size: ellipseRadialRadiiSize(percentage(50), percentage(50)),
        stops: baseStops,
      });
      expect(circleWithRadii.errors.map((e) => [e.code, e.path])).toEqual([
        ['INCOMPATIBLE_RADIAL_SIZE', 'size'],
      ]);

      // ellipse + length -> INCOMPATIBLE_RADIAL_SIZE
      const ellipseWithLength = validateGradient({
        kind: 'radial',
        id: 'r2',
        repeating: false,
        shape: 'ellipse',
        size: circleRadialRadiusSize(length(40, 'px')),
        stops: baseStops,
      });
      expect(ellipseWithLength.errors.map((e) => [e.code, e.path])).toEqual([
        ['INCOMPATIBLE_RADIAL_SIZE', 'size'],
      ]);

      // Negative circle radius (-0.001) -> NEGATIVE_RADIAL_SIZE; 0 is allowed
      const negCircle = createRadialGradient({
        id: 'r3',
        shape: 'circle',
        size: circleRadialRadiusSize(length(-0.001, 'px')),
        stops: baseStops,
      });
      expect(validateGradient(negCircle).errors.map((e) => [e.code, e.path])).toEqual([
        ['NEGATIVE_RADIAL_SIZE', 'size.radius'],
      ]);

      // Circle radius with '%' unit -> INVALID_UNIT (CSS circle requires Length, not Percentage)
      const pctCircle = validateGradient({
        kind: 'radial',
        id: 'r4',
        repeating: false,
        shape: 'circle',
        size: { kind: 'length', radius: percentage(50) },
        stops: baseStops,
      });
      expect(pctCircle.errors.map((e) => [e.code, e.path])).toEqual([
        ['INVALID_UNIT', 'size.radius'],
      ]);

      // Negative ellipse radii & invalid position keywords/edges/units
      const badEllipse = validateGradient({
        kind: 'radial',
        id: 'r5',
        repeating: false,
        shape: 'ellipse',
        size: ellipseRadialRadiiSize(length(-10, 'px'), percentage(-5)),
        position: {
          x: { kind: 'keyword', keyword: 'top' },
          y: { kind: 'edge-offset', edge: 'left', offset: angle(90, 'deg') },
        },
        stops: baseStops,
      });
      expect(badEllipse.errors.map((e) => [e.code, e.path])).toEqual([
        ['NEGATIVE_RADIAL_SIZE', 'size.x'],
        ['NEGATIVE_RADIAL_SIZE', 'size.y'],
        ['INVALID_POSITION', 'position.x.keyword'],
        ['INVALID_POSITION', 'position.y.edge'],
        ['INVALID_UNIT', 'position.y.offset'],
      ]);

      // Invalid radial shape and extent
      const badShapeExtent = validateGradient({
        kind: 'radial',
        id: 'r6',
        repeating: false,
        shape: 'square',
        size: { kind: 'extent', extent: 'nearest-side' },
        stops: baseStops,
      });
      expect(badShapeExtent.errors.map((e) => [e.code, e.path])).toEqual([
        ['INVALID_RADIAL_SHAPE', 'shape'],
        ['INVALID_RADIAL_SIZE', 'size.extent'],
      ]);
    });

    it('validates conic angle and position errors', () => {
      const badConic = validateGradient({
        kind: 'conic',
        id: 'c-bad',
        repeating: false,
        angle: { value: Number.NEGATIVE_INFINITY, unit: '%' },
        position: { x: null, y: { kind: 'value', value: { value: Number.NaN, unit: 'px' } } },
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
        ],
      });
      expect(badConic.errors.map((e) => [e.code, e.path])).toEqual([
        ['INVALID_UNIT', 'angle'],
        ['NON_FINITE_VALUE', 'angle'],
        ['INVALID_POSITION', 'position.x'],
        ['NON_FINITE_VALUE', 'position.y.value'],
      ]);
    });
  });

  describe('warnings: UNNORMALIZED_ANGLE, COLOR_CHANNEL_OUT_OF_RANGE, UNORDERED_STOPS, COLOR_HINT_OUT_OF_RANGE', () => {
    it('reports UNNORMALIZED_ANGLE and COLOR_CHANNEL_OUT_OF_RANGE (including hsl.h === 360 boundary) with valid: true', () => {
      const grad = createLinearGradient({
        id: 'warn-angle-color',
        direction: linearAngleDirection(angle(360, 'deg')),
        stops: [
          createColorStop({ id: 's1', color: srgb(-1, 256, 0, 1.1), position: percentage(0) }),
          createColorStop({
            id: 's2',
            color: hsl(360, 101, -0.1, -0.1),
            position: percentage(100),
          }),
        ],
      });

      const result = validateGradient(grad);
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.warnings.map((w) => [w.code, w.path])).toEqual([
        ['UNNORMALIZED_ANGLE', 'direction.angle'],
        ['COLOR_CHANNEL_OUT_OF_RANGE', 'stops[0].color.r'],
        ['COLOR_CHANNEL_OUT_OF_RANGE', 'stops[0].color.g'],
        ['COLOR_CHANNEL_OUT_OF_RANGE', 'stops[0].color.alpha'],
        ['COLOR_CHANNEL_OUT_OF_RANGE', 'stops[1].color.h'],
        ['COLOR_CHANNEL_OUT_OF_RANGE', 'stops[1].color.s'],
        ['COLOR_CHANNEL_OUT_OF_RANGE', 'stops[1].color.l'],
        ['COLOR_CHANNEL_OUT_OF_RANGE', 'stops[1].color.alpha'],
      ]);

      // Conic negative angle warning
      const conicWarn = createConicGradient({
        id: 'conic-neg-angle',
        angle: angle(-0.25, 'turn'),
        stops: [
          createColorStop({ id: 'c1', color: srgb(255, 0, 0) }),
          createColorStop({ id: 'c2', color: srgb(0, 0, 255) }),
        ],
      });
      expect(validateGradient(conicWarn).warnings.map((w) => [w.code, w.path])).toEqual([
        ['UNNORMALIZED_ANGLE', 'angle'],
      ]);
    });

    it('separates UNORDERED_STOPS (ColorStops) and COLOR_HINT_OUT_OF_RANGE (ColorHints) cleanly', () => {
      // ColorStops are in order (20%, 80%), only hint (90%) is out of range -> only COLOR_HINT_OUT_OF_RANGE
      const hintAbove = createLinearGradient({
        id: 'hint-above',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(20) }),
          createColorHint({ id: 'h1', position: percentage(90) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(80) }),
        ],
      });
      const resAbove = validateGradient(hintAbove);
      expect(resAbove.valid).toBe(true);
      expect(resAbove.warnings).toEqual([
        expect.objectContaining({
          code: 'COLOR_HINT_OUT_OF_RANGE',
          path: 'stops[1].position',
          stopId: 'h1',
          index: 1,
        }),
      ]);

      // Hint below prev stop -> only COLOR_HINT_OUT_OF_RANGE
      const hintBelow = createLinearGradient({
        id: 'hint-below',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(20) }),
          createColorHint({ id: 'h1', position: percentage(10) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(80) }),
        ],
      });
      expect(validateGradient(hintBelow).warnings.map((w) => [w.code, w.path])).toEqual([
        ['COLOR_HINT_OUT_OF_RANGE', 'stops[1].position'],
      ]);

      // Out-of-order color stops across omitted stop or another comparable stop
      const unordered = createLinearGradient({
        id: 'unordered',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(80) }),
          createColorStop({ id: 's2', color: srgb(255, 255, 0) }),
          createColorStop({ id: 's3', color: srgb(0, 255, 0), position: percentage(20) }),
          createColorStop({ id: 's4', color: srgb(0, 0, 255), position: percentage(50) }),
        ],
      });
      expect(validateGradient(unordered).warnings.map((w) => [w.code, w.path])).toEqual([
        ['UNORDERED_STOPS', 'stops[2].position'],
        ['UNORDERED_STOPS', 'stops[3].position'],
      ]);

      // Cross-unit representation ties (0.1turn vs 36deg, 1in vs 25.4mm, 90deg vs Math.PI/2 rad) must NOT falsely warn
      const decimalTieConic = createConicGradient({
        id: 'tie-conic',
        stops: [
          createColorStop({ id: 'c1', color: srgb(255, 0, 0), position: angle(0.1, 'turn') }),
          createColorStop({ id: 'c2', color: srgb(0, 255, 0), position: angle(36, 'deg') }),
          createColorStop({ id: 'c3', color: srgb(0, 0, 255), position: angle(90, 'deg') }),
          createColorStop({
            id: 'c4',
            color: srgb(255, 255, 0),
            position: angle(Math.PI / 2, 'rad'),
          }),
        ],
      });
      expect(validateGradient(decimalTieConic).warnings).toEqual([]);

      const decimalTieLen = createLinearGradient({
        id: 'tie-len',
        stops: [
          createColorStop({ id: 'l1', color: srgb(255, 0, 0), position: length(2.54, 'cm') }),
          createColorStop({ id: 'l2', color: srgb(0, 255, 0), position: length(1, 'in') }),
          createColorStop({ id: 'l3', color: srgb(0, 0, 255), position: length(25.4, 'mm') }),
        ],
      });
      expect(validateGradient(decimalTieLen).warnings).toEqual([]);
    });
  });

  describe('DEGENERATE_REPEATING_INTERVAL (full CSS Color Stop Fixup & numerical safety)', () => {
    const cRed = srgb(255, 0, 0);
    const cYellow = srgb(255, 255, 0);
    const cBlue = srgb(0, 0, 255);

    it('detects provably zero-length repeat intervals including omitted first/last stop fixup', () => {
      // Equal positions
      const equalPct = createLinearGradient({
        id: 'rep-eq',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: percentage(50) }),
          createColorStop({ id: 's2', color: cBlue, position: percentage(50) }),
        ],
      });
      expect(validateGradient(equalPct).warnings.map((w) => w.code)).toEqual([
        'DEGENERATE_REPEATING_INTERVAL',
      ]);

      // Exact cross-unit equality: 90deg === 0.25turn, 1in === 96px
      const exactConicEq = createConicGradient({
        id: 'rep-conic-eq',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: angle(90, 'deg') }),
          createColorStop({ id: 's2', color: cBlue, position: angle(0.25, 'turn') }),
        ],
      });
      expect(validateGradient(exactConicEq).warnings.map((w) => w.code)).toEqual([
        'DEGENERATE_REPEATING_INTERVAL',
      ]);

      const exactLenEq = createLinearGradient({
        id: 'rep-len-eq',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: length(1, 'in') }),
          createColorStop({ id: 's2', color: cBlue, position: length(96, 'px') }),
        ],
      });
      expect(validateGradient(exactLenEq).warnings.map((w) => w.code)).toEqual([
        'DEGENERATE_REPEATING_INTERVAL',
      ]);

      // Omitted first stop (0%) with <= 0 explicit stops
      const omittedFirstZero = createLinearGradient({
        id: 'rep-first-omitted',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed }),
          createColorStop({ id: 's2', color: cYellow, position: length(-5, 'em') }),
          createColorStop({ id: 's3', color: cBlue, position: length(0, 'px') }),
        ],
      });
      expect(validateGradient(omittedFirstZero).warnings.map((w) => w.code)).toEqual([
        'DEGENERATE_REPEATING_INTERVAL',
      ]);

      // Omitted last stop (100%) with first >= 100% (or conic >= 360deg)
      const omittedLastLinear = createLinearGradient({
        id: 'rep-last-omitted',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: percentage(100) }),
          createColorStop({ id: 's2', color: cBlue }),
        ],
      });
      expect(validateGradient(omittedLastLinear).warnings.map((w) => w.code)).toEqual([
        'DEGENERATE_REPEATING_INTERVAL',
      ]);

      const omittedLastConic = createConicGradient({
        id: 'rep-last-conic',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: angle(360, 'deg') }),
          createColorStop({ id: 's2', color: cBlue }),
        ],
      });
      expect(validateGradient(omittedLastConic).warnings.map((w) => w.code)).toEqual([
        'DEGENERATE_REPEATING_INTERVAL',
      ]);

      // Omitted intermediate ColorStop does not expand span
      const omittedMid = createLinearGradient({
        id: 'rep-mid-omitted',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: percentage(50) }),
          createColorStop({ id: 's2', color: cYellow }),
          createColorStop({ id: 's3', color: cBlue, position: percentage(50) }),
        ],
      });
      expect(validateGradient(omittedMid).warnings.map((w) => w.code)).toEqual([
        'DEGENERATE_REPEATING_INTERVAL',
      ]);

      // Intermediate ColorHint <= first stop still degenerates (and emits hint warning)
      const hintBelow = createLinearGradient({
        id: 'rep-hint-below',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: percentage(50) }),
          createColorHint({ id: 'h1', position: percentage(30) }),
          createColorStop({ id: 's2', color: cBlue, position: percentage(50) }),
        ],
      });
      expect(validateGradient(hintBelow).warnings.map((w) => w.code)).toEqual([
        'COLOR_HINT_OUT_OF_RANGE',
        'DEGENERATE_REPEATING_INTERVAL',
      ]);

      // Extreme Number.MAX_VALUE cross-unit comparison works without overflow
      const extremeDegenerate = createLinearGradient({
        id: 'rep-extreme',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: length(Number.MAX_VALUE, 'in') }),
          createColorStop({ id: 's2', color: cBlue, position: length(Number.MAX_VALUE, 'px') }),
        ],
      });
      expect(validateGradient(extremeDegenerate).warnings.map((w) => w.code)).toEqual([
        'UNORDERED_STOPS',
        'DEGENERATE_REPEATING_INTERVAL',
      ]);
    });

    it('accounts for intermediate ColorStops and ColorHints expanding CSS Fixup span, and avoids false positives on indeterminate or tiny values', () => {
      // Intermediate ColorStop at 75% pushes blue 25% up to 75% -> effective span 25% > 0 (NOT degenerate!)
      const midStopExpands = createLinearGradient({
        id: 'rep-mid-stop-expands',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: percentage(50) }),
          createColorStop({ id: 's2', color: cYellow, position: percentage(75) }),
          createColorStop({ id: 's3', color: cBlue, position: percentage(25) }),
        ],
      });
      expect(validateGradient(midStopExpands).warnings.map((w) => w.code)).toEqual([
        'UNORDERED_STOPS',
      ]);

      // Intermediate ColorHint at 80% pushes blue 50% up to 80% per CSS Images 4 §3.4.3 -> effective span 30% > 0!
      const midHintExpands = createLinearGradient({
        id: 'rep-mid-hint-expands',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: percentage(50) }),
          createColorHint({ id: 'h1', position: percentage(80) }),
          createColorStop({ id: 's2', color: cBlue, position: percentage(50) }),
        ],
      });
      expect(validateGradient(midHintExpands).warnings.map((w) => w.code)).toEqual([
        'COLOR_HINT_OUT_OF_RANGE',
      ]);

      // Intermediate ColorHint at 150% with omitted last stop (100%) pushes last stop to 150% > 120%!
      const midHintExpandsOmittedLast = createLinearGradient({
        id: 'rep-mid-hint-omitted-last',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: percentage(120) }),
          createColorHint({ id: 'h1', position: percentage(150) }),
          createColorStop({ id: 's2', color: cBlue }),
        ],
      });
      expect(validateGradient(midHintExpandsOmittedLast).warnings).toEqual([]);

      // Omitted first stop (0%) with intermediate positive stop (1px) pushes last stop to 1px > 0!
      const omittedFirstMidPositive = createLinearGradient({
        id: 'rep-first-omitted-mid-pos',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed }),
          createColorStop({ id: 's2', color: cYellow, position: length(1, 'px') }),
          createColorStop({ id: 's3', color: cBlue, position: percentage(0) }),
        ],
      });
      expect(validateGradient(omittedFirstMidPositive).warnings).toEqual([]);

      // Incomparable intermediate stop (10px vs 50%) cannot prove <= 50% -> NO degenerate warning
      const incomparableMidStop = createLinearGradient({
        id: 'rep-incomp-mid',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: percentage(50) }),
          createColorStop({ id: 's2', color: cYellow, position: length(10, 'px') }),
          createColorStop({ id: 's3', color: cBlue, position: percentage(50) }),
        ],
      });
      expect(validateGradient(incomparableMidStop).warnings).toEqual([]);

      // Incomparable intermediate hint (80px vs 50%) -> NO degenerate warning
      const incomparableMidHint = createLinearGradient({
        id: 'rep-incomp-hint',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: percentage(50) }),
          createColorHint({ id: 'h1', position: length(80, 'px') }),
          createColorStop({ id: 's2', color: cBlue, position: percentage(50) }),
        ],
      });
      expect(validateGradient(incomparableMidHint).warnings).toEqual([]);

      // First explicit length (500px) with omitted last stop (100%) is incomparable -> NO degenerate warning
      const lengthFirstOmittedLast = createLinearGradient({
        id: 'rep-px-omitted-last',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: length(500, 'px') }),
          createColorStop({ id: 's2', color: cBlue }),
        ],
      });
      expect(validateGradient(lengthFirstOmittedLast).warnings).toEqual([]);

      // Underflow safety: 0in to Number.MIN_VALUE px is strictly > 0 -> NO degenerate warning
      const subnormalSpan = createLinearGradient({
        id: 'rep-subnormal',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: length(0, 'in') }),
          createColorStop({ id: 's2', color: cBlue, position: length(Number.MIN_VALUE, 'px') }),
        ],
      });
      expect(validateGradient(subnormalSpan).warnings).toEqual([]);

      // Rounding / transcendental safety: rad vs deg at Math.PI / 2 and 1in vs 25.4mm are conservatively indeterminate
      const radBoundary = createConicGradient({
        id: 'rep-rad-boundary',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: angle(90, 'deg') }),
          createColorStop({ id: 's2', color: cBlue, position: angle(Math.PI / 2, 'rad') }),
        ],
      });
      expect(validateGradient(radBoundary).warnings).toEqual([]);

      const mmInBoundary = createLinearGradient({
        id: 'rep-mm-in-boundary',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: cRed, position: length(1, 'in') }),
          createColorStop({ id: 's2', color: cBlue, position: length(25.4, 'mm') }),
        ],
      });
      expect(validateGradient(mmInBoundary).warnings).toEqual([]);
    });
  });

  describe('normalizeGradient -> validateGradient pipeline', () => {
    it('clears angle/color warnings by default, and clears order/reversal-degeneration warnings only when sortStops: true', () => {
      const messyRepeating = createLinearGradient({
        id: 'pipeline-warn',
        repeating: true,
        direction: linearAngleDirection(angle(450, 'deg')),
        stops: [
          createColorStop({ id: 's1', color: srgb(300, 0, 0), position: percentage(80) }),
          createColorStop({ id: 's2', color: hsl(360, 120, 50), position: percentage(20) }),
        ],
      });

      const before = validateGradient(messyRepeating);
      expect(before.valid).toBe(true);
      expect(before.warnings.map((w) => w.code)).toEqual([
        'UNNORMALIZED_ANGLE',
        'COLOR_CHANNEL_OUT_OF_RANGE',
        'COLOR_CHANNEL_OUT_OF_RANGE',
        'COLOR_CHANNEL_OUT_OF_RANGE',
        'UNORDERED_STOPS',
        'DEGENERATE_REPEATING_INTERVAL',
      ]);

      // Default normalizeGradient (sortStops: false) clears angle & color warnings ONLY
      const defaultNormalized = normalizeGradient(messyRepeating);
      expect(normalizeGradient(defaultNormalized)).toBe(defaultNormalized);
      const afterDefault = validateGradient(defaultNormalized);
      expect(afterDefault.valid).toBe(true);
      expect(afterDefault.warnings.map((w) => w.code)).toEqual([
        'UNORDERED_STOPS',
        'DEGENERATE_REPEATING_INTERVAL',
      ]);

      // Explicit sortStops: true additionally resolves UNORDERED_STOPS and reversal-induced DEGENERATE_REPEATING_INTERVAL
      const sortedNormalized = normalizeGradient(messyRepeating, { sortStops: true });
      expect(normalizeGradient(sortedNormalized, { sortStops: true })).toBe(sortedNormalized);
      const afterSorted = validateGradient(sortedNormalized);
      expect(afterSorted.valid).toBe(true);
      expect(afterSorted.warnings).toEqual([]);

      // Same-position degenerate repeating stays warned even with sortStops: true
      const equalRepeating = createLinearGradient({
        id: 'equal-rep',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(50) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(50) }),
        ],
      });
      const equalAfterSort = normalizeGradient(equalRepeating, { sortStops: true });
      expect(validateGradient(equalAfterSort).warnings.map((w) => w.code)).toEqual([
        'DEGENERATE_REPEATING_INTERVAL',
      ]);
    });

    it('still reports structural and non-normalizable errors after normalizeGradient', () => {
      const broken = createRadialGradient({
        id: '  ',
        shape: 'circle',
        size: circleRadialRadiusSize(length(-20, 'px')),
        stops: [
          createColorStop({
            id: 's1',
            color: srgb(Number.NaN, 300, 0),
            position: percentage(Number.POSITIVE_INFINITY),
          }),
        ],
      });

      const normalized = normalizeGradient(broken, { sortStops: true });
      expect(normalizeGradient(normalized, { sortStops: true })).toBe(normalized);
      const after = validateGradient(normalized);
      expect(after.valid).toBe(false);
      expect(after.errors.map((e) => e.code)).toEqual([
        'INVALID_GRADIENT_ID',
        'NEGATIVE_RADIAL_SIZE',
        'NON_FINITE_VALUE',
        'NON_FINITE_VALUE',
        'INSUFFICIENT_COLOR_STOPS',
      ]);
      // Finite out-of-range channel (300) was clamped, so no color warning remains
      expect(after.warnings).toEqual([]);
    });
  });
});
