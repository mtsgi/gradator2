import {
  angle,
  circleRadialRadiusSize,
  ellipseRadialRadiiSize,
  gradientPosition,
  horizontalEdgeOffset,
  horizontalKeyword,
  hsl,
  isColorHint,
  isColorStop,
  isConicGradient,
  isLinearGradient,
  isRadialGradient,
  length,
  linearAngleDirection,
  linearSideOrCornerDirection,
  percentage,
  positionValue,
  radialExtentSize,
  srgb,
  verticalEdgeOffset,
  verticalKeyword,
  type Color,
  type ColorStop,
  type ConicGradient,
  type Gradient,
  type GradientStop,
  type LinearGradient,
  type RadialGradient,
} from '@gradator/core';
import { describe, expect, it } from 'vite-plus/test';
import { getNamedColorCount } from './parse-named-colors.ts';
import {
  isGradientParseError,
  isGradientParseWarning,
  isParseDeclarationFailure,
  isParseDeclarationSuccess,
  isParseGradientFailure,
  isParseGradientSuccess,
  type ParseDeclarationFailure,
  type ParseDeclarationSuccess,
  type ParseGradientFailure,
  type ParseGradientSuccess,
  type ParseIdContext,
  type ParseOptions,
} from './parse-result.ts';
import { MAX_PARSE_INPUT_LENGTH, MAX_PARSE_NESTING_DEPTH } from './parse-tokenizer.ts';
import { parseDeclaration, parseGradient } from './parse.ts';
import { serializeGradient } from './serialize.ts';

function expectGradientOk(source: string, options?: ParseOptions): ParseGradientSuccess {
  const res = parseGradient(source, options);
  if (!isParseGradientSuccess(res)) {
    throw new Error(
      `Expected parseGradient("${source}") to succeed: ${JSON.stringify(res.errors)}`,
    );
  }
  return res;
}

function expectGradientFail(source: string, options?: ParseOptions): ParseGradientFailure {
  const res = parseGradient(source, options);
  if (!isParseGradientFailure(res)) {
    throw new Error(`Expected parseGradient("${source}") to fail.`);
  }
  return res;
}

function expectDeclOk(source: string, options?: ParseOptions): ParseDeclarationSuccess {
  const res = parseDeclaration(source, options);
  if (!isParseDeclarationSuccess(res)) {
    throw new Error(
      `Expected parseDeclaration("${source}") to succeed: ${JSON.stringify(res.errors)}`,
    );
  }
  return res;
}

function expectDeclFail(source: string, options?: ParseOptions): ParseDeclarationFailure {
  const res = parseDeclaration(source, options);
  if (!isParseDeclarationFailure(res)) {
    throw new Error(`Expected parseDeclaration("${source}") to fail.`);
  }
  return res;
}

function asLinear(gradient: Gradient): LinearGradient {
  if (!isLinearGradient(gradient)) {
    throw new Error(`Expected linear gradient, got ${gradient.kind}.`);
  }
  return gradient;
}

function asRadial(gradient: Gradient): RadialGradient {
  if (!isRadialGradient(gradient)) {
    throw new Error(`Expected radial gradient, got ${gradient.kind}.`);
  }
  return gradient;
}

function asConic(gradient: Gradient): ConicGradient {
  if (!isConicGradient(gradient)) {
    throw new Error(`Expected conic gradient, got ${gradient.kind}.`);
  }
  return gradient;
}

function colorStopsOf(gradient: Gradient): readonly ColorStop[] {
  const allStops: readonly GradientStop[] = gradient.stops;
  return allStops.filter(isColorStop);
}

function colorsOf(gradient: Gradient): readonly Color[] {
  return colorStopsOf(gradient).map((stop) => stop.color);
}

describe('CSS Gradient Parser', () => {
  describe('all 6 gradient variants & Q1 separation', () => {
    it.each([
      ['linear-gradient(red, blue)', 'linear', false],
      ['repeating-linear-gradient(45deg, red 0px, blue 20px)', 'linear', true],
      ['radial-gradient(circle, red, blue)', 'radial', false],
      ['repeating-radial-gradient(red 0%, blue 25%)', 'radial', true],
      ['conic-gradient(from 90deg, red, blue)', 'conic', false],
      ['repeating-conic-gradient(red 0deg, blue 45deg)', 'conic', true],
    ] as const)('parses %s as kind=%s repeating=%s', (css, expectedKind, expectedRepeating) => {
      const res = expectGradientOk(css);
      expect(res.gradient.kind).toBe(expectedKind);
      expect(res.gradient.repeating).toBe(expectedRepeating);
    });

    it('rejects CSS declarations in parseGradient() and bare gradients in parseDeclaration()', () => {
      expect(
        expectGradientFail('background-image: linear-gradient(red, blue);').errors[0]?.code,
      ).toBe('SYNTAX_ERROR');
      expect(expectGradientFail('linear-gradient(red, blue);').errors[0]?.code).toBe(
        'SYNTAX_ERROR',
      );
      expect(expectGradientFail('linear-gradient(red, blue) !important').errors[0]?.code).toBe(
        'SYNTAX_ERROR',
      );
      expect(expectDeclFail('linear-gradient(red, blue)').errors[0]?.code).toBe('SYNTAX_ERROR');
    });
  });

  describe('Q2 double-position color stops & CSS Images 4 single color stop handling', () => {
    it('expands double-position color stops into two independent stops preserving order and unique IDs', () => {
      const res = expectGradientOk('linear-gradient(90deg, red 0% 40%, blue 40% 100%)');
      expect(res.warnings).toEqual([]);
      expect(res.gradient.stops).toHaveLength(4);
      expect(res.gradient.stops).toEqual([
        { kind: 'color', id: 'stop-1', color: srgb(255, 0, 0), position: percentage(0) },
        { kind: 'color', id: 'stop-2', color: srgb(255, 0, 0), position: percentage(40) },
        { kind: 'color', id: 'stop-3', color: srgb(0, 0, 255), position: percentage(40) },
        { kind: 'color', id: 'stop-4', color: srgb(0, 0, 255), position: percentage(100) },
      ]);
      const stops = colorStopsOf(res.gradient);
      expect(stops[0]?.color).not.toBe(stops[1]?.color);
    });

    it('expands a single-entry double-position color stop into 2 stops and validates cleanly (CSS Images 4 + Q2)', () => {
      const linearRes = expectGradientOk('linear-gradient(red 0% 50%)');
      expect(linearRes.warnings).toEqual([]);
      expect(linearRes.gradient.stops).toEqual([
        { kind: 'color', id: 'stop-1', color: srgb(255, 0, 0), position: percentage(0) },
        { kind: 'color', id: 'stop-2', color: srgb(255, 0, 0), position: percentage(50) },
      ]);

      const conicRes = expectGradientOk('conic-gradient(from 0, #336699 0 90deg)');
      expect(conicRes.gradient.stops).toEqual([
        { kind: 'color', id: 'stop-1', color: srgb(0x33, 0x66, 0x99), position: angle(0, 'deg') },
        { kind: 'color', id: 'stop-2', color: srgb(0x33, 0x66, 0x99), position: angle(90, 'deg') },
      ]);
    });

    it('returns UNSUPPORTED_SYNTAX for CSS Images 4 single color stop (0 or 1 position) due to Core >=2 stop constraint', () => {
      for (const css of [
        'linear-gradient(red)',
        'linear-gradient(45deg, red 50%)',
        'radial-gradient(circle, blue)',
        'conic-gradient(from 0, green 25%)',
      ]) {
        expect(expectGradientFail(css).errors[0]?.code).toBe('UNSUPPORTED_SYNTAX');
      }
    });

    it('rejects gradients with zero stops or 3+ positions on a single stop', () => {
      expect(expectGradientFail('linear-gradient()').errors[0]?.code).toBe('SYNTAX_ERROR');
      expect(expectGradientFail('linear-gradient(45deg)').errors[0]?.code).toBe('SYNTAX_ERROR');
      expect(expectGradientFail('linear-gradient(red 0% 20% 40%, blue)').errors[0]?.code).toBe(
        'SYNTAX_ERROR',
      );
    });
  });

  describe('Q3 unsupported CSS syntax returns UNSUPPORTED_SYNTAX without silent approximation', () => {
    it.each([
      ['color interpolation in linear', 'linear-gradient(in oklch, red, blue)'],
      [
        'color interpolation with direction & hue method',
        'linear-gradient(to right in hsl longer hue, red, blue)',
      ],
      ['color interpolation before angle', 'linear-gradient(in srgb 45deg, red, blue)'],
      ['color interpolation in radial', 'radial-gradient(circle in oklch at center, red, blue)'],
      ['color interpolation in conic', 'conic-gradient(from 45deg in oklab, red, blue)'],
      ['oklch() color', 'linear-gradient(oklch(0.7 0.2 120), blue)'],
      ['oklab() color', 'linear-gradient(oklab(0.5 0.1 -0.1), blue)'],
      ['lab() color', 'linear-gradient(lab(50% 40 30), blue)'],
      ['lch() color', 'linear-gradient(lch(50% 40 30), blue)'],
      ['hwb() color', 'linear-gradient(hwb(120 10% 20%), blue)'],
      ['color(display-p3)', 'linear-gradient(color(display-p3 1 0 0), blue)'],
      ['color-mix()', 'linear-gradient(color-mix(in srgb, red 50%, blue), white)'],
      ['light-dark()', 'linear-gradient(light-dark(white, black), blue)'],
      ['currentColor keyword', 'linear-gradient(currentColor, blue)'],
      ['system color CanvasText', 'linear-gradient(CanvasText, blue)'],
      ['CSS Color 4 missing component none', 'linear-gradient(rgb(255 none 0), blue)'],
      ['CSS Color 4 missing alpha none', 'linear-gradient(hsl(120 50% 50% / none), blue)'],
      ['relative color syntax rgb(from ...)', 'linear-gradient(rgb(from red r g b), blue)'],
      ['relative color syntax hsl(from ...)', 'linear-gradient(hsl(from red h s l), blue)'],
      ['out-of-gamut HSL saturation > 100% (modern)', 'linear-gradient(hsl(0 150% 40%), blue)'],
      ['out-of-gamut HSL saturation > 100% (legacy)', 'linear-gradient(hsl(0, 150%, 40%), blue)'],
      ['out-of-gamut HSL lightness < 0% (modern)', 'linear-gradient(hsl(120 50% -10%), blue)'],
      ['out-of-gamut HSL lightness > 100% (modern)', 'linear-gradient(hsl(120 50% 120%), blue)'],
      ['out-of-gamut HSL lightness > 100% (legacy)', 'linear-gradient(hsl(120, 50%, 120%), blue)'],
      ['var() in stop color', 'linear-gradient(var(--primary), blue)'],
      ['calc() in stop position', 'linear-gradient(red calc(50% + 10px), blue)'],
      ['min() in radial radius', 'radial-gradient(circle min(50px, 10vw), red, blue)'],
      ['clamp() in position', 'radial-gradient(at clamp(10px, 50%, 100px) center, red, blue)'],
      ['calc() in color channel', 'linear-gradient(rgb(calc(100 + 50) 0 0), blue)'],
      ['unsupported CSS length unit ch', 'linear-gradient(red 10ch, blue 100%)'],
      ['unsupported CSS length unit dvh', 'radial-gradient(circle 20dvh, red, blue)'],
      ['unsupported CSS length unit cqw', 'radial-gradient(at 10cqw 50%, red, blue)'],
      ['vendor prefixed -webkit-linear-gradient', '-webkit-linear-gradient(left, red, blue)'],
      ['image-set()', 'image-set(linear-gradient(red, blue) 1x)'],
      [
        'multiple layers in parseGradient',
        'linear-gradient(red, blue), radial-gradient(white, black)',
      ],
      ['composite value leading color', 'red linear-gradient(red, blue)'],
      ['composite value trailing repeat', 'linear-gradient(red, blue) no-repeat'],
      ['CSS escape sequence', 'linear-\\67 radient(red, blue)'],
    ])('rejects %s with UNSUPPORTED_SYNTAX', (_label, css) => {
      const res = expectGradientFail(css);
      expect(res.errors[0]?.code).toBe('UNSUPPORTED_SYNTAX');
      expect(isGradientParseError(res.errors[0]!)).toBe(true);
    });
  });

  describe('Q4 omitted defaults, equivalent conversions, unitless 0, and strict CSS Values 4 <position>', () => {
    it('preserves omitted direction / shape / size / angle / position / stop positions as undefined', () => {
      const lin = asLinear(expectGradientOk('linear-gradient(red, blue)').gradient);
      expect(lin.direction).toBeUndefined();
      expect(lin.stops[0]?.position).toBeUndefined();

      const rad = asRadial(expectGradientOk('radial-gradient(60px, red, blue)').gradient);
      expect(rad.shape).toBeUndefined();
      expect(rad.size).toEqual(circleRadialRadiusSize(length(60, 'px')));
      expect(rad.position).toBeUndefined();

      const radEllipse = asRadial(
        expectGradientOk('radial-gradient(80px 40%, red, blue)').gradient,
      );
      expect(radEllipse.shape).toBeUndefined();
      expect(radEllipse.size).toEqual(ellipseRadialRadiiSize(length(80, 'px'), percentage(40)));

      const conic = asConic(expectGradientOk('conic-gradient(red, blue)').gradient);
      expect(conic.angle).toBeUndefined();
      expect(conic.position).toBeUndefined();
    });

    it('supports unitless 0 across length, linear angle, and conic from/stop/hint angles (CSS Images 4)', () => {
      const lin = asLinear(expectGradientOk('linear-gradient(0, red 0, 0, blue 100%)').gradient);
      expect(lin.direction).toEqual(linearAngleDirection(angle(0, 'deg')));
      expect(lin.stops[0]?.position).toEqual(length(0, 'px'));
      expect(lin.stops[1]?.position).toEqual(length(0, 'px'));

      const rad = asRadial(
        expectGradientOk('radial-gradient(0 50% at 0 0, red 0, blue 100%)').gradient,
      );
      expect(rad.size).toEqual(ellipseRadialRadiiSize(length(0, 'px'), percentage(50)));
      expect(rad.position).toEqual(
        gradientPosition(positionValue(length(0, 'px')), positionValue(length(0, 'px'))),
      );
      expect(rad.stops[0]?.position).toEqual(length(0, 'px'));

      const conic = asConic(
        expectGradientOk('conic-gradient(from 0 at 0 50%, red 0, 0, blue 1turn)').gradient,
      );
      expect(conic.angle).toEqual(angle(0, 'deg'));
      expect(conic.position).toEqual(
        gradientPosition(positionValue(length(0, 'px')), positionValue(percentage(50))),
      );
      expect(conic.stops[0]?.position).toEqual(angle(0, 'deg'));
      const conicStops: readonly GradientStop[] = conic.stops;
      expect(isColorHint(conicStops[1]!)).toBe(true);
      expect(conic.stops[1]?.position).toEqual(angle(0, 'deg'));

      // Non-zero unitless numbers must be rejected
      expect(parseGradient('linear-gradient(45, red, blue)').ok).toBe(false);
      expect(parseGradient('linear-gradient(red 50, blue)').ok).toBe(false);
      expect(parseGradient('conic-gradient(from 90, red, blue)').ok).toBe(false);
      expect(parseGradient('conic-gradient(red 45, blue)').ok).toBe(false);
    });

    it('normalizes horizontal-first linear corner keywords (e.g. "to right top" -> "top right")', () => {
      const pairs = [
        ['to right top', 'top right'],
        ['to left top', 'top left'],
        ['to right bottom', 'bottom right'],
        ['to left bottom', 'bottom left'],
      ] as const;

      for (const [input, expected] of pairs) {
        const lin = asLinear(expectGradientOk(`linear-gradient(${input}, red, blue)`).gradient);
        expect(lin.direction).toEqual(linearSideOrCornerDirection(expected));
      }
      expect(parseGradient('linear-gradient(to top bottom, red, blue)').ok).toBe(false);
      expect(parseGradient('linear-gradient(to left right, red, blue)').ok).toBe(false);
      expect(parseGradient('linear-gradient(to center, red, blue)').ok).toBe(false);
    });

    it('supports flexible radial prelude ordering and rejects incompatible shape/size combinations', () => {
      const r1 = asRadial(
        expectGradientOk('radial-gradient(closest-side circle at center, red, blue)').gradient,
      );
      expect(r1.shape).toBe('circle');
      expect(r1.size).toEqual(radialExtentSize('closest-side'));

      const r2 = asRadial(expectGradientOk('radial-gradient(60px circle, red, blue)').gradient);
      expect(r2.shape).toBe('circle');
      expect(r2.size).toEqual(circleRadialRadiusSize(length(60, 'px')));

      const r3 = asRadial(
        expectGradientOk('radial-gradient(50% 30px ellipse, red, blue)').gradient,
      );
      expect(r3.shape).toBe('ellipse');
      expect(r3.size).toEqual(ellipseRadialRadiiSize(percentage(50), length(30, 'px')));

      for (const bad of [
        'radial-gradient(50%, red, blue)',
        'radial-gradient(circle 50%, red, blue)',
        'radial-gradient(ellipse 60px, red, blue)',
        'radial-gradient(circle 50% 30px, red, blue)',
        'radial-gradient(-10px, red, blue)',
        'radial-gradient(50% -10px, red, blue)',
        'radial-gradient(at center circle, red, blue)',
        'radial-gradient(50% circle 30px, red, blue)',
      ]) {
        expect(expectGradientFail(bad).errors[0]?.code).toBe('INVALID_VALUE');
      }
    });

    it('parses CSS Values 4 1-, 2-, and 4-value <position> syntax and rejects 3-value <bg-position> syntax', () => {
      expect(
        asRadial(expectGradientOk('radial-gradient(at left, red, blue)').gradient).position,
      ).toEqual(gradientPosition(horizontalKeyword('left'), verticalKeyword('center')));
      expect(
        asRadial(expectGradientOk('radial-gradient(at top, red, blue)').gradient).position,
      ).toEqual(gradientPosition(horizontalKeyword('center'), verticalKeyword('top')));
      expect(
        asConic(expectGradientOk('conic-gradient(at 25%, red, blue)').gradient).position,
      ).toEqual(gradientPosition(positionValue(percentage(25)), verticalKeyword('center')));

      expect(
        asRadial(expectGradientOk('radial-gradient(at bottom left, red, blue)').gradient).position,
      ).toEqual(gradientPosition(horizontalKeyword('left'), verticalKeyword('bottom')));
      expect(
        asRadial(expectGradientOk('radial-gradient(at center right, red, blue)').gradient).position,
      ).toEqual(gradientPosition(horizontalKeyword('right'), verticalKeyword('center')));

      expect(
        asRadial(expectGradientOk('radial-gradient(at bottom 12px right 20%, red, blue)').gradient)
          .position,
      ).toEqual(
        gradientPosition(
          horizontalEdgeOffset('right', percentage(20)),
          verticalEdgeOffset('bottom', length(12, 'px')),
        ),
      );

      // 3-value syntax MUST be rejected per CSS Values 4 <position>
      for (const threeVal of [
        'radial-gradient(at right 20px center, red, blue)',
        'radial-gradient(at left 10px top, red, blue)',
        'radial-gradient(at center bottom 20px, red, blue)',
        'conic-gradient(at top 10px left, red, blue)',
      ]) {
        expect(expectGradientFail(threeVal).errors[0]?.code).toBe('INVALID_VALUE');
      }

      for (const badPos of [
        'radial-gradient(at left right, red, blue)',
        'radial-gradient(at top bottom, red, blue)',
        'radial-gradient(at top 20%, red, blue)',
        'radial-gradient(at 20% left, red, blue)',
        'radial-gradient(at center 10px top 20px, red, blue)',
        'radial-gradient(at left 10px right 20px, red, blue)',
        'conic-gradient(at center from 45deg, red, blue)',
      ]) {
        expect(parseGradient(badPos).ok).toBe(false);
      }
    });
  });

  describe('Q5 precision, units, stop ordering, out-of-range positions & Core warnings preservation', () => {
    it('preserves tiny numbers, mixed units, unordered stops, out-of-range positions, and unnormalized angles without calling normalizeGradient', () => {
      const res = expectGradientOk(
        'linear-gradient(-45deg, red 1e-7%, yellow 120%, blue -10%, green 2.5rem)',
      );
      const lin = asLinear(res.gradient);

      expect(lin.direction).toEqual(linearAngleDirection(angle(-45, 'deg')));
      expect(lin.stops.map((s) => s.position)).toEqual([
        percentage(1e-7),
        percentage(120),
        percentage(-10),
        length(2.5, 'rem'),
      ]);

      const warningCodes = res.warnings.map((w) => w.code);
      expect(warningCodes).toContain('UNNORMALIZED_ANGLE');
      expect(warningCodes).toContain('UNORDERED_STOPS');
    });

    it('preserves DEGENERATE_REPEATING_INTERVAL and COLOR_HINT_OUT_OF_RANGE warnings from Core', () => {
      const degen = expectGradientOk('repeating-linear-gradient(red 50%, blue 50%)');
      expect(degen.warnings.some((w) => w.code === 'DEGENERATE_REPEATING_INTERVAL')).toBe(true);

      const hintOut = expectGradientOk('linear-gradient(red 20%, 80%, blue 50%)');
      expect(hintOut.warnings.some((w) => w.code === 'COLOR_HINT_OUT_OF_RANGE')).toBe(true);
    });

    it('rejects invalid color hint placement (leading, trailing, consecutive) and incompatible stop units', () => {
      for (const bad of [
        'linear-gradient(50%, red, blue)',
        'linear-gradient(red, blue, 50%)',
        'linear-gradient(red, 30%, 60%, blue)',
        'linear-gradient(red 45deg, blue 90deg)',
        'conic-gradient(red 20px, blue 40px)',
        'linear-gradient(0% red, blue 100%)',
      ]) {
        expect(parseGradient(bad).ok).toBe(false);
      }
    });
  });

  describe('Q6 deterministic and custom ID generation', () => {
    it('assigns deterministic default IDs to gradient, stops, and hints', () => {
      const res = expectGradientOk('linear-gradient(red 0%, 50%, blue 100%)');
      expect(res.gradient.id).toBe('gradient-1');
      expect(res.gradient.stops.map((s) => s.id)).toEqual(['stop-1', 'hint-1', 'stop-2']);
    });

    it('passes exact ParseIdContext to custom generateId', () => {
      const calls: ParseIdContext[] = [];
      const res = expectGradientOk('linear-gradient(red 0% 25%, 50%, blue 100%)', {
        generateId(ctx) {
          calls.push(ctx);
          return `${ctx.kind}:${ctx.index}:${ctx.stopIndex ?? 'root'}`;
        },
      });
      expect(calls).toEqual([
        { kind: 'gradient', index: 0 },
        { kind: 'stop', index: 0, stopIndex: 0 },
        { kind: 'stop', index: 1, stopIndex: 1 },
        { kind: 'hint', index: 0, stopIndex: 2 },
        { kind: 'stop', index: 2, stopIndex: 3 },
      ]);
      expect(res.gradient.id).toBe('gradient:0:root');
      expect(res.gradient.stops.map((s) => s.id)).toEqual([
        'stop:0:0',
        'stop:1:1',
        'hint:0:2',
        'stop:2:3',
      ]);
    });

    it('handles custom generateId failures, invalid IDs, duplicate IDs, and bad options safely', () => {
      expect(
        expectGradientFail('linear-gradient(red, blue)', {
          generateId() {
            throw new Error('boom');
          },
        }).errors[0]?.code,
      ).toBe('ID_GENERATION_FAILED');

      expect(
        expectGradientFail('linear-gradient(red, blue)', {
          generateId: () => '   ',
        }).errors[0]?.code,
      ).toBe('INVALID_GENERATED_ID');

      expect(
        expectGradientFail('linear-gradient(red, blue)', {
          generateId: (ctx) => (ctx.kind === 'gradient' ? 'g1' : 'dup'),
        }).errors[0]?.code,
      ).toBe('DUPLICATE_GENERATED_ID');

      expect(
        expectGradientFail('linear-gradient(red, blue)', null as unknown as ParseOptions).errors[0]
          ?.code,
      ).toBe('INVALID_PARSE_OPTION');

      expect(
        expectGradientFail('linear-gradient(red, blue)', {
          generateId: 123 as unknown as () => string,
        }).errors[0]?.code,
      ).toBe('INVALID_PARSE_OPTION');
    });

    it('returns ID_GENERATION_FAILED safely when custom generateId throws non-stringifiable values', () => {
      const throwingErrorGetter = new Error('hidden');
      Object.defineProperty(throwingErrorGetter, 'message', {
        get() {
          throw new Error('message getter failed');
        },
      });

      const throwables: readonly unknown[] = [
        Object.create(null),
        {
          toString() {
            throw new Error('toString failed');
          },
        },
        {
          [Symbol.toPrimitive]() {
            throw new Error('toPrimitive failed');
          },
        },
        throwingErrorGetter,
        Symbol('id-failure'),
        null,
        undefined,
        42,
      ];

      for (const thrown of throwables) {
        const res = expectGradientFail('linear-gradient(red, blue)', {
          generateId() {
            throw thrown;
          },
        });
        expect(res.errors[0]?.code).toBe('ID_GENERATION_FAILED');
        expect(res.errors[0]?.message).toContain('Custom generateId threw an error');
      }
    });

    it('handles throwing ParseOptions getters, single-read generateId getter, and revoked proxies safely', () => {
      const getterThrowsError = Object.defineProperty({}, 'generateId', {
        get() {
          throw new Error('getter boom');
        },
      }) as ParseOptions;

      const getterThrowsNullProto = Object.defineProperty({}, 'generateId', {
        get() {
          throw Object.create(null);
        },
      }) as ParseOptions;

      const getterThrowsUnprintable = Object.defineProperty({}, 'generateId', {
        get() {
          throw {
            toString() {
              throw new Error('nested toString fail');
            },
          };
        },
      }) as ParseOptions;

      for (const badOpts of [getterThrowsError, getterThrowsNullProto, getterThrowsUnprintable]) {
        const gradRes = expectGradientFail('linear-gradient(red, blue)', badOpts);
        expect(gradRes.errors[0]?.code).toBe('INVALID_PARSE_OPTION');
        expect(gradRes.errors[0]?.path).toBe('options.generateId');

        const declRes = expectDeclFail('background-image: linear-gradient(red, blue);', badOpts);
        expect(declRes.errors[0]?.code).toBe('INVALID_PARSE_OPTION');
        expect(declRes.errors[0]?.path).toBe('options.generateId');
      }

      // Confirm options.generateId is read only once
      let getterReadCount = 0;
      const singleReadOptions = Object.defineProperty({}, 'generateId', {
        get() {
          getterReadCount += 1;
          if (getterReadCount > 1) {
            throw new Error('options.generateId must be read only once');
          }
          return (ctx: ParseIdContext) => `once-${ctx.kind}-${ctx.index}`;
        },
      }) as ParseOptions;

      const singleReadRes = expectGradientOk('linear-gradient(red, blue)', singleReadOptions);
      expect(getterReadCount).toBe(1);
      expect(singleReadRes.gradient.id).toBe('once-gradient-0');

      // Revoked Proxy passed as options must return INVALID_PARSE_OPTION without throwing
      const revocable = Proxy.revocable({}, {});
      revocable.revoke();
      const revokedGrad = expectGradientFail(
        'linear-gradient(red, blue)',
        revocable.proxy as ParseOptions,
      );
      expect(revokedGrad.errors[0]?.code).toBe('INVALID_PARSE_OPTION');

      const revokedDecl = expectDeclFail(
        'background-image: linear-gradient(red, blue);',
        revocable.proxy as ParseOptions,
      );
      expect(revokedDecl.errors[0]?.code).toBe('INVALID_PARSE_OPTION');
    });
  });

  describe('Q7 & Q10 CSS declarations and !important', () => {
    it('parses standard, vendor-prefixed, and custom properties with optional semicolon and !important', () => {
      const std = expectDeclOk('BACKGROUND-IMAGE: linear-gradient(red, blue);');
      expect(std.property).toBe('background-image');
      expect(std.important).toBe(false);

      const noSemi = expectDeclOk('background: radial-gradient(white, black)');
      expect(noSemi.property).toBe('background');
      expect(noSemi.important).toBe(false);

      const vendor = expectDeclOk('-Webkit-Mask-Image: conic-gradient(red, blue) !IMPORTANT;');
      expect(vendor.property).toBe('-webkit-mask-image');
      expect(vendor.important).toBe(true);

      const custom = expectDeclOk(
        '  --Hero_Gradient-1 : linear-gradient(red, blue) ! /*note*/ important ; ',
      );
      expect(custom.property).toBe('--Hero_Gradient-1');
      expect(custom.important).toBe(true);
    });

    it('rejects invalid properties, bad priority tokens, composite values, multi-layers, and multi-declarations', () => {
      expect(expectDeclFail('--: linear-gradient(red, blue);').errors[0]?.code).toBe(
        'INVALID_VALUE',
      );
      expect(
        expectDeclFail('background-image: linear-gradient(red, blue) !urgent;').errors[0]?.code,
      ).toBe('SYNTAX_ERROR');
      expect(
        expectDeclFail(
          'background-image: linear-gradient(red, blue), radial-gradient(white, black);',
        ).errors[0]?.code,
      ).toBe('UNSUPPORTED_SYNTAX');
      expect(
        expectDeclFail('background: #fff linear-gradient(red, blue) no-repeat center / cover;')
          .errors[0]?.code,
      ).toBe('UNSUPPORTED_SYNTAX');
      expect(
        expectDeclFail('background-image: linear-gradient(red, blue); color: white;').errors[0]
          ?.code,
      ).toBe('UNSUPPORTED_SYNTAX');
      expect(
        expectDeclFail('.box { background-image: linear-gradient(red, blue); }').errors[0]?.code,
      ).toBe('UNSUPPORTED_SYNTAX');
      expect(expectDeclFail('background-image: linear-gradient(red, blue);;').errors[0]?.code).toBe(
        'SYNTAX_ERROR',
      );
    });
  });

  describe('Q9 color notations, CSS Color 4 clamping, and numeric precision', () => {
    it('supports all 148 CSS Color 4 named colors, transparent, and 3/4/6/8-digit HEX', () => {
      expect(getNamedColorCount()).toBe(148);

      const res = expectGradientOk(
        'linear-gradient(#f80, #0f8c, #112233, #11223380, RebeccaPurple, darkslategrey, transparent)',
      );
      expect(res.warnings).toEqual([]);
      expect(colorsOf(res.gradient)).toEqual([
        srgb(0xff, 0x88, 0x00, 1),
        srgb(0x00, 0xff, 0x88, 0xcc / 255),
        srgb(0x11, 0x22, 0x33, 1),
        srgb(0x11, 0x22, 0x33, 0x80 / 255),
        srgb(102, 51, 153, 1),
        srgb(47, 79, 79, 1),
        srgb(0, 0, 0, 0),
      ]);

      expect(parseGradient('linear-gradient(#12, blue)').ok).toBe(false);
      expect(parseGradient('linear-gradient(#12345, blue)').ok).toBe(false);
      expect(parseGradient('linear-gradient(#gggggg, blue)').ok).toBe(false);
    });

    it('converts RGB percentages accurately without binary 2.55 drift and clamps with COLOR_CHANNEL_CLAMPED warnings', () => {
      const exactRes = expectGradientOk(
        'linear-gradient(rgb(100% 50% 14% / 50%), rgb(3% 20% 0% / 100%))',
      );
      expect(exactRes.warnings).toEqual([]);
      expect(colorsOf(exactRes.gradient)).toEqual([
        srgb(255, 127.5, 35.7, 0.5),
        srgb(7.65, 51, 0, 1),
      ]);

      // Clamping example from Issue #12 Q9 + huge percentage overflow safety
      const clampedRes = expectGradientOk(
        'linear-gradient(rgb(300 -10 128 / 150%), rgb(1e308% -50% 0% / -20%))',
      );
      expect(colorsOf(clampedRes.gradient)).toEqual([srgb(255, 0, 128, 1), srgb(255, 0, 0, 0)]);

      const clampWarnings = clampedRes.warnings.filter(isGradientParseWarning);
      expect(clampWarnings).toHaveLength(6);
      for (const w of clampWarnings) {
        expect(w.code).toBe('COLOR_CHANNEL_CLAMPED');
        expect(w.span).toBeDefined();
      }
    });

    it('validates modern vs legacy RGB/HSL syntax differences strictly', () => {
      expect(parseGradient('linear-gradient(rgb(255 50% 0 / 50%), blue)').ok).toBe(true);
      expect(parseGradient('linear-gradient(rgb(255, 50%, 0), blue)').ok).toBe(false);
      expect(parseGradient('linear-gradient(rgb(255, 0, 0 / 0.5), blue)').ok).toBe(false);

      const modernHsl = expectGradientOk(
        'linear-gradient(hsl(120 80 50 / 0.5), hsla(240 100 50 / 50%))',
      );
      expect(colorsOf(modernHsl.gradient)).toEqual([hsl(120, 80, 50, 0.5), hsl(240, 100, 50, 0.5)]);
      expect(parseGradient('linear-gradient(hsl(120, 80, 50), blue)').ok).toBe(false);
    });

    it('clamps negative HSL saturation per CSS Color 4 §7, converts HSL hue units with precision and overflow safety', () => {
      const res = expectGradientOk(
        'linear-gradient(hsl(0.25turn -20% 50% / 120%), hsl(100grad 100% 50%), hsl(-60deg 50% 50%), hsl(360deg 50% 50%))',
      );
      expect(colorsOf(res.gradient)).toEqual([
        hsl(90, 0, 50, 1),
        hsl(90, 100, 50, 1),
        hsl(300, 50, 50, 1),
        hsl(0, 50, 50, 1),
      ]);
      // Negative saturation + alpha > 100% produce 2 clamp warnings; hue wrap does not
      expect(res.warnings.filter(isGradientParseWarning)).toHaveLength(2);

      // Tiny positive hue precision & huge hue overflow safety
      const precisionRes = expectGradientOk(
        'linear-gradient(hsl(1e-12deg 50% 50%), hsl(1e-12turn 50% 50%), hsl(-1e-20deg 50% 50%), hsl(1e308turn 50% 50%), hsl(1e308grad 50% 50%))',
      );
      const colors = colorsOf(precisionRes.gradient);
      expect(colors[0]).toEqual(hsl(1e-12, 50, 50, 1));
      expect(colors[1]).toEqual(hsl(1e-12 * 360, 50, 50, 1));
      // -1e-20deg wraps to 0 so it stays strictly inside [0, 360)
      expect(colors[2]).toEqual(hsl(0, 50, 50, 1));
      expect(colors[3]).toEqual(hsl(0, 50, 50, 1));
      const h4 = colors[4]!.space === 'hsl' ? colors[4]!.h : -1;
      expect(Number.isFinite(h4)).toBe(true);
      expect(h4).toBeGreaterThanOrEqual(0);
      expect(h4).toBeLessThan(360);
    });
  });

  describe('comments, whitespace, case-insensitivity, robustness, and semantic round-trip', () => {
    it('handles comments, arbitrary whitespace/newlines, and mixed casing', () => {
      const css = `
        /* lead */
        REPEATING-LINEAR-GRADIENT(
          /* dir */ TO   Right   Bottom ,
          /* s1 */ RGB( 255 /*r*/ 0 0 / 50% ) 0PX ,
          /* hint */ 15PX ,
          /* s2 */ HSLA( 200DEG , 80% , 50% , 75% ) 30PX
        )
        /* tail */
      `;
      const parsed = expectGradientOk(css);
      expect(parsed.warnings).toEqual([]);

      const serialized = serializeGradient(parsed.gradient);
      if (!serialized.ok) {
        throw new Error('Expected serializeGradient to succeed.');
      }
      expect(serialized.css).toBe(
        'repeating-linear-gradient(to bottom right, rgb(255 0 0 / 0.5) 0px, 15px, hsl(200 80% 50% / 0.75) 30px)',
      );

      // parse -> serialize -> parse idempotence
      const reparsed = expectGradientOk(serialized.css);
      expect(reparsed.gradient).toEqual(parsed.gradient);
    });

    it('safely rejects non-strings, empty strings, malformed CSS, huge inputs, and deep nesting without throwing', () => {
      for (const bad of [
        '' as string,
        '   /* only comment */  ',
        123 as unknown as string,
        null as unknown as string,
        undefined as unknown as string,
        'linear-gradient(red, blue',
        'linear-gradient(red,, blue)',
        'linear-gradient(, red, blue)',
        'linear-gradient(red, blue,)',
        'linear-gradient(rgb(255 0 0), blue))',
        'linear-gradient(/* unterminated',
        'linear-gradient(red 1e400%, blue)',
        `linear-gradient(${'('.repeat(MAX_PARSE_NESTING_DEPTH + 5)}red, blue${')'.repeat(MAX_PARSE_NESTING_DEPTH + 5)})`,
        `linear-gradient(red, ${' '.repeat(MAX_PARSE_INPUT_LENGTH)}blue)`,
      ]) {
        expect(parseGradient(bad).ok).toBe(false);
        expect(parseDeclaration(bad).ok).toBe(false);
      }
    });
  });
});
