import {
  angle,
  circleRadialRadiusSize,
  createColorHint,
  createColorStop,
  createConicGradient,
  createLinearGradient,
  createRadialGradient,
  ellipseRadialRadiiSize,
  gradientPosition,
  horizontalEdgeOffset,
  horizontalKeyword,
  hsl,
  length,
  linearAngleDirection,
  linearSideOrCornerDirection,
  normalizeGradient,
  percentage,
  positionValue,
  radialExtentSize,
  srgb,
  verticalEdgeOffset,
  verticalKeyword,
  type Gradient,
  type LinearSideOrCorner,
  type RadialExtent,
} from '@gradator/core';
import { describe, expect, expectTypeOf, it } from 'vite-plus/test';
import {
  isGradientSerializeFailure,
  isGradientSerializeOptionError,
  isGradientSerializeSuccess,
  type GradientSerializeFailure,
  type GradientSerializeResult,
  type GradientSerializeSuccess,
  type SerializeDeclarationOptions,
  type SerializeGradientOptions,
} from './serialize-result.ts';
import { serializeDeclaration, serializeGradient } from './serialize.ts';

function expectSuccess(result: GradientSerializeResult): GradientSerializeSuccess {
  expect(isGradientSerializeSuccess(result)).toBe(true);
  if (!result.ok) {
    throw new Error(`Expected serialize success, got errors: ${JSON.stringify(result.errors)}`);
  }
  return result;
}

function expectFailure(result: GradientSerializeResult): GradientSerializeFailure {
  expect(isGradientSerializeFailure(result)).toBe(true);
  if (result.ok) {
    throw new Error(`Expected serialize failure, got css: "${result.css}"`);
  }
  return result;
}

/**
 * CSS Gradient Serializer の仕様網羅マトリクス・境界値・警告/正規化連携・
 * 不正モデル・オプション固有検証を担当するユニットテスト。
 *
 * 将来の Parser でも再利用するクリーンな代表ケースの回帰テストは
 * `packages/css/test/fixtures/` および `serialize-fixtures.test.ts` に分離しています。
 */
describe('serializeGradient', () => {
  describe('linear and repeating-linear gradients', () => {
    it('serializes linear-gradient and repeating-linear-gradient with omitted direction', () => {
      const linear = createLinearGradient({
        id: 'lin-basic',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
        ],
      });
      const repeating = createLinearGradient({
        id: 'lin-repeat',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: length(20, 'px') }),
        ],
      });

      const linearResult = expectSuccess(serializeGradient(linear));
      expect(linearResult.css).toBe('linear-gradient(rgb(255 0 0), rgb(0 0 255))');
      expect(linearResult.warnings).toEqual([]);

      const repeatingResult = expectSuccess(serializeGradient(repeating));
      expect(repeatingResult.css).toBe(
        'repeating-linear-gradient(rgb(255 0 0) 0%, rgb(0 0 255) 20px)',
      );
      expect(repeatingResult.warnings).toEqual([]);
    });

    it('serializes angle directions across all AngleUnits including explicit default-like values', () => {
      const cases = [
        { dir: angle(135, 'deg'), expected: '135deg' },
        { dir: angle(180, 'deg'), expected: '180deg' },
        { dir: angle(0, 'deg'), expected: '0deg' },
        { dir: angle(0, 'turn'), expected: '0turn' },
        { dir: angle(0.25, 'turn'), expected: '0.25turn' },
        { dir: angle(1.5, 'rad'), expected: '1.5rad' },
        { dir: angle(200, 'grad'), expected: '200grad' },
      ];

      for (const { dir, expected } of cases) {
        const gradient = createLinearGradient({
          id: `lin-${expected}`,
          direction: linearAngleDirection(dir),
          stops: [
            createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
            createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
          ],
        });
        const result = expectSuccess(serializeGradient(gradient));
        expect(result.css).toBe(`linear-gradient(${expected}, rgb(255 0 0), rgb(0 0 255))`);
      }
    });

    it('serializes all 8 side-or-corner keywords without omitting explicit "to bottom"', () => {
      const targets: readonly LinearSideOrCorner[] = [
        'top',
        'right',
        'bottom',
        'left',
        'top left',
        'top right',
        'bottom left',
        'bottom right',
      ];

      for (const target of targets) {
        const gradient = createLinearGradient({
          id: `lin-${target}`,
          direction: linearSideOrCornerDirection(target),
          stops: [
            createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
            createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
          ],
        });
        const result = expectSuccess(serializeGradient(gradient));
        expect(result.css).toBe(`linear-gradient(to ${target}, rgb(255 0 0), rgb(0 0 255))`);
      }
    });
  });

  describe('radial and repeating-radial gradients', () => {
    const baseStops = [
      createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(0) }),
      createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(100) }),
    ] as const;

    it('serializes omitted geometry, explicit shapes, extents, radii, and repeating', () => {
      const omitted = createRadialGradient({ id: 'rad-omitted', stops: baseStops });
      expect(expectSuccess(serializeGradient(omitted)).css).toBe(
        'radial-gradient(rgb(255 0 0) 0%, rgb(0 0 255) 100%)',
      );

      const circleOnly = createRadialGradient({
        id: 'rad-circle',
        shape: 'circle',
        stops: baseStops,
      });
      expect(expectSuccess(serializeGradient(circleOnly)).css).toBe(
        'radial-gradient(circle, rgb(255 0 0) 0%, rgb(0 0 255) 100%)',
      );

      const ellipseOnly = createRadialGradient({
        id: 'rad-ellipse',
        shape: 'ellipse',
        stops: baseStops,
      });
      expect(expectSuccess(serializeGradient(ellipseOnly)).css).toBe(
        'radial-gradient(ellipse, rgb(255 0 0) 0%, rgb(0 0 255) 100%)',
      );

      const extents: readonly RadialExtent[] = [
        'closest-side',
        'farthest-side',
        'closest-corner',
        'farthest-corner',
      ];
      for (const extent of extents) {
        const withoutShape = createRadialGradient({
          id: `rad-${extent}`,
          size: radialExtentSize(extent),
          stops: baseStops,
        });
        expect(expectSuccess(serializeGradient(withoutShape)).css).toBe(
          `radial-gradient(${extent}, rgb(255 0 0) 0%, rgb(0 0 255) 100%)`,
        );

        const withCircle = createRadialGradient({
          id: `rad-circle-${extent}`,
          shape: 'circle',
          size: radialExtentSize(extent),
          stops: baseStops,
        });
        expect(expectSuccess(serializeGradient(withCircle)).css).toBe(
          `radial-gradient(circle ${extent}, rgb(255 0 0) 0%, rgb(0 0 255) 100%)`,
        );

        const withEllipse = createRadialGradient({
          id: `rad-ellipse-${extent}`,
          shape: 'ellipse',
          size: radialExtentSize(extent),
          stops: baseStops,
        });
        expect(expectSuccess(serializeGradient(withEllipse)).css).toBe(
          `radial-gradient(ellipse ${extent}, rgb(255 0 0) 0%, rgb(0 0 255) 100%)`,
        );
      }

      const implicitCircleLength = createRadialGradient({
        id: 'rad-len',
        size: circleRadialRadiusSize(length(50, 'px')),
        stops: baseStops,
      });
      expect(expectSuccess(serializeGradient(implicitCircleLength)).css).toBe(
        'radial-gradient(50px, rgb(255 0 0) 0%, rgb(0 0 255) 100%)',
      );

      const explicitCircleLength = createRadialGradient({
        id: 'rad-circle-len',
        shape: 'circle',
        size: circleRadialRadiusSize(length(0, 'rem')),
        stops: baseStops,
      });
      expect(expectSuccess(serializeGradient(explicitCircleLength)).css).toBe(
        'radial-gradient(circle 0rem, rgb(255 0 0) 0%, rgb(0 0 255) 100%)',
      );

      const implicitEllipseRadii = createRadialGradient({
        id: 'rad-radii',
        size: ellipseRadialRadiiSize(length(80, 'px'), percentage(40)),
        stops: baseStops,
      });
      expect(expectSuccess(serializeGradient(implicitEllipseRadii)).css).toBe(
        'radial-gradient(80px 40%, rgb(255 0 0) 0%, rgb(0 0 255) 100%)',
      );

      const fullRepeating = createRadialGradient({
        id: 'rad-full-repeat',
        repeating: true,
        shape: 'ellipse',
        size: ellipseRadialRadiiSize(percentage(50), length(30, 'px')),
        position: gradientPosition(horizontalKeyword('left'), verticalKeyword('top')),
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(25) }),
        ],
      });
      expect(expectSuccess(serializeGradient(fullRepeating)).css).toBe(
        'repeating-radial-gradient(ellipse 50% 30px at left top, rgb(255 0 0) 0%, rgb(0 0 255) 25%)',
      );
    });

    it('serializes position-only radial prelude without shape or size', () => {
      const posOnly = createRadialGradient({
        id: 'rad-pos-only',
        position: gradientPosition(horizontalKeyword('center'), verticalKeyword('center')),
        stops: baseStops,
      });
      expect(expectSuccess(serializeGradient(posOnly)).css).toBe(
        'radial-gradient(at center center, rgb(255 0 0) 0%, rgb(0 0 255) 100%)',
      );
    });
  });

  describe('conic and repeating-conic gradients', () => {
    const conicStops = [
      createColorStop({ id: 'c1', color: hsl(0, 100, 50), position: angle(0, 'deg') }),
      createColorStop({ id: 'c2', color: hsl(120, 100, 50), position: percentage(50) }),
      createColorStop({ id: 'c3', color: hsl(240, 100, 50), position: angle(1, 'turn') }),
    ] as const;

    it('serializes omitted prelude, angle-only, position-only, angle+position, and repeating', () => {
      const bare = createConicGradient({ id: 'con-bare', stops: conicStops });
      expect(expectSuccess(serializeGradient(bare)).css).toBe(
        'conic-gradient(hsl(0 100% 50%) 0deg, hsl(120 100% 50%) 50%, hsl(240 100% 50%) 1turn)',
      );

      const angleOnly = createConicGradient({
        id: 'con-angle',
        angle: angle(0, 'deg'),
        stops: conicStops,
      });
      expect(expectSuccess(serializeGradient(angleOnly)).css).toBe(
        'conic-gradient(from 0deg, hsl(0 100% 50%) 0deg, hsl(120 100% 50%) 50%, hsl(240 100% 50%) 1turn)',
      );

      const posOnly = createConicGradient({
        id: 'con-pos',
        position: gradientPosition(positionValue(percentage(25)), positionValue(percentage(75))),
        stops: conicStops,
      });
      expect(expectSuccess(serializeGradient(posOnly)).css).toBe(
        'conic-gradient(at 25% 75%, hsl(0 100% 50%) 0deg, hsl(120 100% 50%) 50%, hsl(240 100% 50%) 1turn)',
      );

      const fullRepeating = createConicGradient({
        id: 'con-repeat',
        repeating: true,
        angle: angle(90, 'deg'),
        position: gradientPosition(
          horizontalEdgeOffset('right', length(10, 'px')),
          verticalKeyword('center'),
        ),
        stops: [
          createColorStop({ id: 'c1', color: srgb(255, 0, 0), position: angle(0, 'grad') }),
          createColorStop({ id: 'c2', color: srgb(0, 0, 255), position: angle(0.5, 'rad') }),
        ],
      });
      expect(expectSuccess(serializeGradient(fullRepeating)).css).toBe(
        'repeating-conic-gradient(from 90deg at right 10px top 50%, rgb(255 0 0) 0grad, rgb(0 0 255) 0.5rad)',
      );
    });
  });

  describe('GradientPosition conversion to CSS <position>', () => {
    const stops = [
      createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
      createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
    ] as const;

    it('emits 2-value syntax when neither axis uses edge-offset', () => {
      const cases = [
        {
          position: gradientPosition(horizontalKeyword('center'), verticalKeyword('center')),
          expected: 'center center',
        },
        {
          position: gradientPosition(horizontalKeyword('left'), verticalKeyword('bottom')),
          expected: 'left bottom',
        },
        {
          position: gradientPosition(horizontalKeyword('right'), positionValue(percentage(30))),
          expected: 'right 30%',
        },
        {
          position: gradientPosition(positionValue(length(20, 'px')), verticalKeyword('top')),
          expected: '20px top',
        },
        {
          position: gradientPosition(positionValue(length(0, 'px')), positionValue(percentage(50))),
          expected: '0px 50%',
        },
      ];

      for (const { position, expected } of cases) {
        const gradient = createRadialGradient({ id: `pos-${expected}`, position, stops });
        expect(expectSuccess(serializeGradient(gradient)).css).toBe(
          `radial-gradient(at ${expected}, rgb(255 0 0), rgb(0 0 255))`,
        );
      }
    });

    it('converts any edge-offset combination into CSS Values 4 valid 4-value <position>', () => {
      const cases = [
        {
          position: gradientPosition(
            horizontalEdgeOffset('right', length(20, 'px')),
            verticalEdgeOffset('bottom', percentage(10)),
          ),
          expected: 'right 20px bottom 10%',
        },
        {
          position: gradientPosition(
            horizontalEdgeOffset('left', length(-12, 'px')),
            verticalKeyword('top'),
          ),
          expected: 'left -12px top 0%',
        },
        {
          position: gradientPosition(
            horizontalEdgeOffset('right', length(20, 'px')),
            verticalKeyword('center'),
          ),
          expected: 'right 20px top 50%',
        },
        {
          position: gradientPosition(
            horizontalEdgeOffset('right', length(20, 'px')),
            verticalKeyword('bottom'),
          ),
          expected: 'right 20px bottom 0%',
        },
        {
          position: gradientPosition(
            horizontalEdgeOffset('right', length(20, 'px')),
            positionValue(percentage(35)),
          ),
          expected: 'right 20px top 35%',
        },
        {
          position: gradientPosition(
            horizontalKeyword('left'),
            verticalEdgeOffset('bottom', length(15, 'px')),
          ),
          expected: 'left 0% bottom 15px',
        },
        {
          position: gradientPosition(
            horizontalKeyword('center'),
            verticalEdgeOffset('top', length(8, 'rem')),
          ),
          expected: 'left 50% top 8rem',
        },
        {
          position: gradientPosition(
            horizontalKeyword('right'),
            verticalEdgeOffset('bottom', length(15, 'px')),
          ),
          expected: 'right 0% bottom 15px',
        },
        {
          position: gradientPosition(
            positionValue(length(10, 'vw')),
            verticalEdgeOffset('bottom', percentage(20)),
          ),
          expected: 'left 10vw bottom 20%',
        },
      ];

      for (const { position, expected } of cases) {
        const gradient = createRadialGradient({ id: `pos4-${expected}`, position, stops });
        expect(expectSuccess(serializeGradient(gradient)).css).toBe(
          `radial-gradient(at ${expected}, rgb(255 0 0), rgb(0 0 255))`,
        );
      }
    });
  });

  describe('sRGB, HSL, and alpha formatting (modern and legacy)', () => {
    it('formats sRGB and HSL colors in modern (default) and legacy formats', () => {
      const gradient = createLinearGradient({
        id: 'colors',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 87, 34) }),
          createColorStop({ id: 's2', color: srgb(127.5, 0, 255, 0.5) }),
          createColorStop({ id: 's3', color: hsl(260, 80, 55) }),
          createColorStop({ id: 's4', color: hsl(120.25, 100, 50, 0) }),
        ],
      });

      expect(expectSuccess(serializeGradient(gradient)).css).toBe(
        'linear-gradient(rgb(255 87 34), rgb(127.5 0 255 / 0.5), hsl(260 80% 55%), hsl(120.25 100% 50% / 0))',
      );

      expect(expectSuccess(serializeGradient(gradient, { colorFormat: 'modern' })).css).toBe(
        'linear-gradient(rgb(255 87 34), rgb(127.5 0 255 / 0.5), hsl(260 80% 55%), hsl(120.25 100% 50% / 0))',
      );

      expect(expectSuccess(serializeGradient(gradient, { colorFormat: 'legacy' })).css).toBe(
        'linear-gradient(rgb(255, 87, 34), rgba(127.5, 0, 255, 0.5), hsl(260, 80%, 55%), hsla(120.25, 100%, 50%, 0))',
      );
    });
  });

  describe('ColorStop, ColorHint, and omitted positions', () => {
    it('serializes mixed ColorStop (with and without position) and ColorHint', () => {
      const linear = createLinearGradient({
        id: 'hints-linear',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
          createColorHint({ id: 'h1', position: percentage(30) }),
          createColorStop({ id: 's2', color: srgb(0, 255, 0), position: length(50, 'px') }),
          createColorHint({ id: 'h2', position: length(75, 'px') }),
          createColorStop({ id: 's3', color: srgb(0, 0, 255) }),
        ],
      });

      expect(expectSuccess(serializeGradient(linear)).css).toBe(
        'linear-gradient(rgb(255 0 0), 30%, rgb(0 255 0) 50px, 75px, rgb(0 0 255))',
      );

      const conic = createConicGradient({
        id: 'hints-conic',
        stops: [
          createColorStop({ id: 's1', color: hsl(0, 100, 50), position: angle(0, 'deg') }),
          createColorHint({ id: 'h1', position: angle(45, 'deg') }),
          createColorStop({ id: 's2', color: hsl(180, 100, 50), position: percentage(50) }),
        ],
      });

      expect(expectSuccess(serializeGradient(conic)).css).toBe(
        'conic-gradient(hsl(0 100% 50%) 0deg, 45deg, hsl(180 100% 50%) 50%)',
      );
    });
  });

  describe('number formatting, precision, scientific notation, and negative zero', () => {
    it('preserves full original numeric precision by default without scientific notation or -0', () => {
      const gradient = createLinearGradient({
        id: 'num-default',
        direction: linearAngleDirection(angle(-0, 'deg')),
        stops: [
          createColorStop({
            id: 's1',
            color: srgb(-0, 0.1 + 0.2, 255, -0),
            position: percentage(0),
          }),
          createColorStop({
            id: 's2',
            color: srgb(0, 0, 255, 0.9999999),
            position: percentage(1e-7),
          }),
          createColorStop({
            id: 's3',
            color: srgb(0, 255, 0, 0.0000001),
            position: length(1e21, 'px'),
          }),
          createColorStop({
            id: 's4',
            color: hsl(-0, 100 / 3, 50),
            position: length(1.23e-7, 'rem'),
          }),
        ],
      });

      const result = expectSuccess(serializeGradient(gradient));
      expect(result.css).toBe(
        'linear-gradient(0deg, rgb(0 0.30000000000000004 255 / 0) 0%, rgb(0 0 255 / 0.9999999) 0.0000001%, rgb(0 255 0 / 0.0000001) 1000000000000000000000px, hsl(0 33.333333333333336% 50%) 0.000000123rem)',
      );
      expect(result.css).not.toMatch(/[eE][+-]?\d/);
      expect(result.css).not.toContain('-0');
    });

    it('preserves tiny stop differences and non-degenerate repeating intervals by default, while explicit precision can round/collapse them', () => {
      const tinyRepeating = createLinearGradient({
        id: 'tiny-repeat',
        repeating: true,
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(1e-7) }),
        ],
      });

      // Default (precision: null) preserves the non-degenerate 0%..0.0000001% interval
      const defaultResult = expectSuccess(serializeGradient(tinyRepeating));
      expect(defaultResult.warnings).toEqual([]);
      expect(defaultResult.css).toBe(
        'repeating-linear-gradient(rgb(255 0 0) 0%, rgb(0 0 255) 0.0000001%)',
      );

      // Explicit precision: 6 rounds 1e-7% down to 0% (explicit opt-in may collapse tiny differences)
      const roundedResult = expectSuccess(serializeGradient(tinyRepeating, { precision: 6 }));
      expect(roundedResult.warnings).toEqual([]);
      expect(roundedResult.css).toBe('repeating-linear-gradient(rgb(255 0 0) 0%, rgb(0 0 255) 0%)');

      // Explicit precision: 7 keeps 0.0000001% intact
      const precision7Result = expectSuccess(serializeGradient(tinyRepeating, { precision: 7 }));
      expect(precision7Result.css).toBe(
        'repeating-linear-gradient(rgb(255 0 0) 0%, rgb(0 0 255) 0.0000001%)',
      );
    });

    it('preserves near-1 and near-0 alpha by default and reflects rounding changes when explicit precision is set', () => {
      const gradient = createLinearGradient({
        id: 'alpha-precision',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0, 0.9999999) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255, 0.0000001) }),
        ],
      });

      // Default preserves exact alpha values in both modern and legacy formats
      expect(expectSuccess(serializeGradient(gradient)).css).toBe(
        'linear-gradient(rgb(255 0 0 / 0.9999999), rgb(0 0 255 / 0.0000001))',
      );
      expect(expectSuccess(serializeGradient(gradient, { colorFormat: 'legacy' })).css).toBe(
        'linear-gradient(rgba(255, 0, 0, 0.9999999), rgba(0, 0, 255, 0.0000001))',
      );

      // Explicit precision: 6 rounds 0.9999999 -> 1 (omitting redundant alpha) and 0.0000001 -> 0
      expect(expectSuccess(serializeGradient(gradient, { precision: 6 })).css).toBe(
        'linear-gradient(rgb(255 0 0), rgb(0 0 255 / 0))',
      );
      expect(
        expectSuccess(serializeGradient(gradient, { colorFormat: 'legacy', precision: 6 })).css,
      ).toBe('linear-gradient(rgb(255, 0, 0), rgba(0, 0, 255, 0))');
    });

    it('handles rounding edge cases (negative tiny values -> 0, 1.005, carry propagation, precision: 0, MAX_SAFE_INTEGER)', () => {
      const gradient = createLinearGradient({
        id: 'round-edges',
        direction: linearAngleDirection(angle(-1e-9, 'deg')),
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(1.005) }),
          createColorStop({ id: 's2', color: srgb(0, 255, 0), position: percentage(9.9999999) }),
          createColorStop({ id: 's3', color: srgb(0, 0, 255), position: percentage(999.9999999) }),
          createColorStop({ id: 's4', color: srgb(0, 0, 0), position: percentage(-0.0000005) }),
        ],
      });

      expect(expectSuccess(serializeGradient(gradient, { precision: 6 })).css).toBe(
        'linear-gradient(0deg, rgb(255 0 0) 1.005%, rgb(0 255 0) 10%, rgb(0 0 255) 1000%, rgb(0 0 0) -0.000001%)',
      );
      expect(expectSuccess(serializeGradient(gradient, { precision: 2 })).css).toBe(
        'linear-gradient(0deg, rgb(255 0 0) 1.01%, rgb(0 255 0) 10%, rgb(0 0 255) 1000%, rgb(0 0 0) 0%)',
      );
      expect(expectSuccess(serializeGradient(gradient, { precision: 0 })).css).toBe(
        'linear-gradient(0deg, rgb(255 0 0) 1%, rgb(0 255 0) 10%, rgb(0 0 255) 1000%, rgb(0 0 0) 0%)',
      );

      // Huge safe integer precision must skip rounding in O(fracDigits.length) without allocating
      const hugePrecisionResult = expectSuccess(
        serializeGradient(gradient, { precision: Number.MAX_SAFE_INTEGER }),
      );
      expect(hugePrecisionResult.css).toBe(
        expectSuccess(serializeGradient(gradient, { precision: null })).css,
      );

      // Large exponent without scientific notation even when rounding is enabled
      const hugeExponent = createLinearGradient({
        id: 'huge-exp',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: length(-1.23e21, 'px') }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: length(1.23e21, 'px') }),
        ],
      });
      expect(expectSuccess(serializeGradient(hugeExponent, { precision: 2 })).css).toBe(
        'linear-gradient(rgb(255 0 0) -1230000000000000000000px, rgb(0 0 255) 1230000000000000000000px)',
      );
    });
  });

  describe('validateGradient integration, warnings, errors, and normalization responsibility', () => {
    it('succeeds with warnings and does not implicitly normalize or reorder stops', () => {
      const unnormalized = createLinearGradient({
        id: 'warn-all',
        repeating: true,
        direction: linearAngleDirection(angle(450, 'deg')),
        stops: [
          createColorStop({ id: 's1', color: srgb(300, -10, 0, 1.5), position: percentage(80) }),
          createColorHint({ id: 'h1', position: percentage(10) }),
          createColorStop({ id: 's2', color: hsl(400, 120, -5), position: percentage(20) }),
        ],
      });

      const result = expectSuccess(serializeGradient(unnormalized));
      expect(result.css).toBe(
        'repeating-linear-gradient(450deg, rgb(300 -10 0 / 1.5) 80%, 10%, hsl(400 120% -5%) 20%)',
      );
      const warningCodes = result.warnings.map((w) => w.code);
      expect(warningCodes).toContain('UNNORMALIZED_ANGLE');
      expect(warningCodes).toContain('COLOR_CHANNEL_OUT_OF_RANGE');
      expect(warningCodes).toContain('UNORDERED_STOPS');
      expect(warningCodes).toContain('COLOR_HINT_OUT_OF_RANGE');
      expect(warningCodes).toContain('DEGENERATE_REPEATING_INTERVAL');

      // Calling normalizeGradient() explicitly beforehand produces normalized CSS
      const normalized = normalizeGradient(unnormalized);
      const normalizedResult = expectSuccess(serializeGradient(normalized));
      expect(normalizedResult.css).toBe(
        'repeating-linear-gradient(90deg, rgb(255 0 0) 80%, 10%, hsl(40 100% 0%) 20%)',
      );
      expect(normalizedResult.warnings.map((w) => w.code)).not.toContain('UNNORMALIZED_ANGLE');
      expect(normalizedResult.warnings.map((w) => w.code)).not.toContain(
        'COLOR_CHANNEL_OUT_OF_RANGE',
      );
    });

    it('returns failure without throwing for invalid gradient models and corrupted runtime inputs', () => {
      const insufficientStops = createLinearGradient({
        id: 'bad-stops',
        stops: [createColorStop({ id: 's1', color: srgb(255, 0, 0) })],
      });
      const insufficientResult = expectFailure(serializeGradient(insufficientStops));
      expect(insufficientResult.errors.map((e) => e.code)).toContain('INSUFFICIENT_COLOR_STOPS');

      const negativeRadius = createRadialGradient({
        id: 'bad-radius',
        shape: 'circle',
        size: circleRadialRadiusSize(length(-10, 'px')),
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
        ],
      });
      const negativeRadiusResult = expectFailure(serializeGradient(negativeRadius));
      expect(negativeRadiusResult.errors.map((e) => e.code)).toContain('NEGATIVE_RADIAL_SIZE');

      const invalidHint = createLinearGradient({
        id: 'bad-hint',
        stops: [
          createColorHint({ id: 'h0', position: percentage(10) }),
          createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
        ],
      });
      const invalidHintResult = expectFailure(serializeGradient(invalidHint));
      expect(invalidHintResult.errors.map((e) => e.code)).toContain('INVALID_COLOR_HINT_PLACEMENT');

      const nonFinite = createLinearGradient({
        id: 'bad-nan',
        direction: linearAngleDirection(angle(Number.NaN, 'deg')),
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
        ],
      });
      const nonFiniteResult = expectFailure(serializeGradient(nonFinite));
      expect(nonFiniteResult.errors.map((e) => e.code)).toContain('NON_FINITE_VALUE');

      // Runtime-corrupted inputs (null, incompatible radial size, sparse stops)
      const nullResult = expectFailure(serializeGradient(null as unknown as Gradient));
      expect(nullResult.errors.map((e) => e.code)).toContain('INVALID_GRADIENT');

      const incompatibleRadial = {
        kind: 'radial',
        id: 'bad-radial',
        repeating: false,
        shape: 'circle',
        size: ellipseRadialRadiiSize(percentage(50), percentage(50)),
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
        ],
      } as unknown as Gradient;
      const incompatibleRadialResult = expectFailure(serializeGradient(incompatibleRadial));
      expect(incompatibleRadialResult.errors.map((e) => e.code)).toContain(
        'INCOMPATIBLE_RADIAL_SIZE',
      );

      const sparseStops: unknown[] = [];
      sparseStops.length = 2;
      sparseStops[0] = createColorStop({ id: 's1', color: srgb(255, 0, 0) });
      const sparseResult = expectFailure(
        serializeGradient({
          kind: 'linear',
          id: 'sparse',
          repeating: false,
          stops: sparseStops,
        } as unknown as Gradient),
      );
      expect(sparseResult.errors.map((e) => e.code)).toContain('INVALID_STOPS');
    });

    it('never mutates the input gradient or options (verified with Object.freeze)', () => {
      const stop1 = Object.freeze({
        kind: 'color' as const,
        id: 's1',
        color: Object.freeze(srgb(255, -0, 0, 1)),
        position: Object.freeze(percentage(-0)),
      });
      const stop2 = Object.freeze({
        kind: 'color' as const,
        id: 's2',
        color: Object.freeze(hsl(180, 50, 50, 0.5)),
        position: Object.freeze(percentage(100)),
      });
      const frozenGradient = Object.freeze({
        kind: 'linear' as const,
        id: 'frozen',
        repeating: false,
        direction: Object.freeze(linearAngleDirection(Object.freeze(angle(450, 'deg')))),
        stops: Object.freeze([stop1, stop2]),
      });
      const frozenOptions: SerializeGradientOptions = Object.freeze({
        colorFormat: 'modern',
        precision: 2,
      });

      const result = expectSuccess(serializeGradient(frozenGradient, frozenOptions));
      expect(result.css).toBe(
        'linear-gradient(450deg, rgb(255 0 0) 0%, hsl(180 50% 50% / 0.5) 100%)',
      );
      expect(Object.is(stop1.color.g, -0)).toBe(true);
      expect(Object.is(stop1.position.value, -0)).toBe(true);
    });
  });

  describe('invalid serializeGradient options', () => {
    const validGradient = createLinearGradient({
      id: 'opt-test',
      stops: [
        createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
        createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
      ],
    });

    it('rejects invalid options without throwing and collects both model and option errors', () => {
      const invalidCases: readonly { readonly options: unknown; readonly expectedPath: string }[] =
        [
          { options: null, expectedPath: 'options' },
          { options: 'modern', expectedPath: 'options' },
          { options: [], expectedPath: 'options' },
          { options: { colorFormat: 'hex' }, expectedPath: 'options.colorFormat' },
          { options: { precision: -1 }, expectedPath: 'options.precision' },
          { options: { precision: 1.5 }, expectedPath: 'options.precision' },
          { options: { precision: Number.NaN }, expectedPath: 'options.precision' },
          { options: { precision: Number.POSITIVE_INFINITY }, expectedPath: 'options.precision' },
          {
            options: { precision: Number.MAX_SAFE_INTEGER + 1 },
            expectedPath: 'options.precision',
          },
          { options: { precision: '6' }, expectedPath: 'options.precision' },
        ];

      for (const { options, expectedPath } of invalidCases) {
        const result = expectFailure(
          serializeGradient(validGradient, options as SerializeGradientOptions),
        );
        expect(result.errors.some(isGradientSerializeOptionError)).toBe(true);
        expect(result.errors.map((e) => e.path)).toContain(expectedPath);
      }

      // Simultaneous model error and option error are both collected
      const invalidModel = createLinearGradient({ id: 'one-stop', stops: [] });
      const combined = expectFailure(
        serializeGradient(invalidModel, {
          colorFormat: 'invalid' as unknown as 'modern',
          precision: -2,
        }),
      );
      expect(combined.errors.map((e) => e.code)).toContain('INSUFFICIENT_COLOR_STOPS');
      expect(combined.errors.filter(isGradientSerializeOptionError).map((e) => e.path)).toEqual([
        'options.colorFormat',
        'options.precision',
      ]);
    });
  });
});

describe('serializeDeclaration', () => {
  const gradient = createLinearGradient({
    id: 'decl-grad',
    direction: linearAngleDirection(angle(90, 'deg')),
    stops: [
      createColorStop({ id: 's1', color: srgb(255, 87, 34, 0.5), position: percentage(0) }),
      createColorStop({ id: 's2', color: srgb(33, 150, 243), position: percentage(100) }),
    ],
  });

  it('defaults to background-image with trailing semicolon and supports custom options', () => {
    expect(expectSuccess(serializeDeclaration(gradient)).css).toBe(
      'background-image: linear-gradient(90deg, rgb(255 87 34 / 0.5) 0%, rgb(33 150 243) 100%);',
    );

    const validProperties = [
      'background',
      'background-image',
      'mask-image',
      'border-image-source',
      'list-style-image',
      '-webkit-mask-image',
      '--my-gradient',
      '--bg_1',
      '--1',
    ];
    for (const property of validProperties) {
      const result = expectSuccess(serializeDeclaration(gradient, { property }));
      expect(result.css).toBe(
        `${property}: linear-gradient(90deg, rgb(255 87 34 / 0.5) 0%, rgb(33 150 243) 100%);`,
      );
    }

    expect(
      expectSuccess(
        serializeDeclaration(gradient, {
          property: 'background',
          includeSemicolon: false,
          colorFormat: 'legacy',
        }),
      ).css,
    ).toBe('background: linear-gradient(90deg, rgba(255, 87, 34, 0.5) 0%, rgb(33, 150, 243) 100%)');

    const decimalGradient = createLinearGradient({
      id: 'decl-precision',
      stops: [
        createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(100 / 3) }),
        createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(100) }),
      ],
    });
    expect(expectSuccess(serializeDeclaration(decimalGradient, { precision: 2 })).css).toBe(
      'background-image: linear-gradient(rgb(255 0 0) 33.33%, rgb(0 0 255) 100%);',
    );
  });

  it('rejects invalid property names, includeSemicolon, and invalid models without throwing', () => {
    const invalidProperties = [
      '',
      '   ',
      ' background-image ',
      '--',
      '-',
      '-1prop',
      '1prop',
      'background_image',
      'background-image:',
      'background-image; color: red',
      'background image',
      'background/*comment*/',
      'background\n',
      '背景',
    ];

    for (const property of invalidProperties) {
      const result = expectFailure(serializeDeclaration(gradient, { property }));
      expect(result.errors.some(isGradientSerializeOptionError)).toBe(true);
      expect(result.errors.map((e) => e.path)).toContain('options.property');
    }

    const badSemicolon = expectFailure(
      serializeDeclaration(gradient, {
        includeSemicolon: 'yes' as unknown as boolean,
      }),
    );
    expect(badSemicolon.errors.map((e) => e.path)).toContain('options.includeSemicolon');

    const nonObjectOptions = expectFailure(
      serializeDeclaration(gradient, null as unknown as SerializeDeclarationOptions),
    );
    expect(nonObjectOptions.errors.map((e) => e.path)).toEqual(['options']);

    // Preserves warnings on valid gradient
    const warningGradient = createLinearGradient({
      id: 'decl-warn',
      direction: linearAngleDirection(angle(450, 'deg')),
      stops: [
        createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
        createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
      ],
    });
    const warned = expectSuccess(serializeDeclaration(warningGradient));
    expect(warned.warnings.map((w) => w.code)).toContain('UNNORMALIZED_ANGLE');
    expect(warned.css).toBe(
      'background-image: linear-gradient(450deg, rgb(255 0 0), rgb(0 0 255));',
    );
  });

  it('maintains type signatures compatible with isolatedDeclarations', () => {
    expectTypeOf(serializeGradient).toEqualTypeOf<
      (gradient: Gradient, options?: SerializeGradientOptions) => GradientSerializeResult
    >();
    expectTypeOf(serializeDeclaration).toEqualTypeOf<
      (gradient: Gradient, options?: SerializeDeclarationOptions) => GradientSerializeResult
    >();
  });
});
