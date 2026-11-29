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
  type CircleRadialGradient,
  type ConicGradient,
  type EllipseRadialGradient,
  type Gradient,
  type LinearGradient,
  type RadialGradient,
  type UnspecifiedShapeRadialGradient,
} from './gradient.ts';
import { wrapPeriodic } from './normalize-validate-internal.ts';
import { normalizeGradient, type NormalizeGradientOptions } from './normalize.ts';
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

function expectIdempotent<TGradient extends Gradient>(
  gradient: TGradient,
  options?: NormalizeGradientOptions,
): ReturnType<typeof normalizeGradient<TGradient>> {
  const normalized = normalizeGradient(gradient, options);
  expect(normalizeGradient(normalized, options)).toBe(normalized);
  return normalized;
}

describe('normalizeGradient', () => {
  describe('wrapPeriodic precision and boundary values', () => {
    it('preserves tiny positive values already within [0, period) without losing precision', () => {
      expect(wrapPeriodic(1e-20, 360)).toBe(1e-20);
      expect(wrapPeriodic(Number.MIN_VALUE, 360)).toBe(Number.MIN_VALUE);
      expect(wrapPeriodic(1e-20, 1)).toBe(1e-20);
      expect(wrapPeriodic(Number.MIN_VALUE, 1)).toBe(Number.MIN_VALUE);
      expect(wrapPeriodic(1e-20, 2 * Math.PI)).toBe(1e-20);
      expect(wrapPeriodic(Number.MIN_VALUE, 400)).toBe(Number.MIN_VALUE);
    });

    it('wraps positive remainders without adding period and clamps negative tiny underflows to 0', () => {
      const positiveOver = 360 + 1e-12;
      expect(wrapPeriodic(positiveOver, 360)).toBe(positiveOver % 360);
      expect(wrapPeriodic(720 + 1e-10, 360)).toBe((720 + 1e-10) % 360);

      // Negative values whose remainder + period rounds up to period must map to 0, never period
      expect(Object.is(wrapPeriodic(-1e-20, 360), 0)).toBe(true);
      expect(Object.is(wrapPeriodic(-Number.MIN_VALUE, 360), 0)).toBe(true);
      expect(Object.is(wrapPeriodic(-1e-17, 1), 0)).toBe(true);
      expect(Object.is(wrapPeriodic(-Number.MIN_VALUE, 1), 0)).toBe(true);
      expect(Object.is(wrapPeriodic(-1e-20, 2 * Math.PI), 0)).toBe(true);

      // Representable negative tiny values strictly below period stay in [0, period)
      const wrappedTurn = wrapPeriodic(-1e-15, 1);
      expect(wrappedTurn).toBeGreaterThan(0);
      expect(wrappedTurn).toBeLessThan(1);
    });

    it('handles exact zero, negative zero, exact period multiples, and non-finite inputs', () => {
      expect(Object.is(wrapPeriodic(0, 360), 0)).toBe(true);
      expect(Object.is(wrapPeriodic(-0, 360), 0)).toBe(true);
      expect(Object.is(wrapPeriodic(360, 360), 0)).toBe(true);
      expect(Object.is(wrapPeriodic(-360, 360), 0)).toBe(true);
      expect(Object.is(wrapPeriodic(720, 360), 0)).toBe(true);
      expect(Object.is(wrapPeriodic(400, 400), 0)).toBe(true);
      expect(Object.is(wrapPeriodic(1, 1), 0)).toBe(true);
      expect(Object.is(wrapPeriodic(2 * Math.PI, 2 * Math.PI), 0)).toBe(true);
      expect(Object.is(wrapPeriodic(-2 * Math.PI, 2 * Math.PI), 0)).toBe(true);

      expect(Number.isNaN(wrapPeriodic(Number.NaN, 360))).toBe(true);
      expect(wrapPeriodic(Number.POSITIVE_INFINITY, 360)).toBe(Number.POSITIVE_INFINITY);
      expect(wrapPeriodic(Number.NEGATIVE_INFINITY, 360)).toBe(Number.NEGATIVE_INFINITY);
    });
  });

  describe('angle normalization', () => {
    it('wraps linear direction angle into [0, fullTurn) while preserving unit and tiny positive precision', () => {
      const baseStops = [
        createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(0) }),
        createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(100) }),
      ];

      const degCase = expectIdempotent(
        createLinearGradient({
          id: 'lin-deg',
          direction: linearAngleDirection(angle(-90, 'deg')),
          stops: baseStops,
        }),
      );
      expect(degCase.direction).toEqual(linearAngleDirection(angle(270, 'deg')));
      expect(degCase.stops).toBe(degCase.stops);

      const degExact = expectIdempotent(
        createLinearGradient({
          id: 'lin-deg-360',
          direction: linearAngleDirection(angle(360, 'deg')),
          stops: baseStops,
        }),
      );
      expect(degExact.direction).toEqual(linearAngleDirection(angle(0, 'deg')));

      const gradCase = expectIdempotent(
        createLinearGradient({
          id: 'lin-grad',
          direction: linearAngleDirection(angle(450, 'grad')),
          stops: baseStops,
        }),
      );
      expect(gradCase.direction).toEqual(linearAngleDirection(angle(50, 'grad')));

      const turnCase = expectIdempotent(
        createLinearGradient({
          id: 'lin-turn',
          direction: linearAngleDirection(angle(-0.25, 'turn')),
          stops: baseStops,
        }),
      );
      expect(turnCase.direction).toEqual(linearAngleDirection(angle(0.75, 'turn')));

      const radCase = expectIdempotent(
        createLinearGradient({
          id: 'lin-rad',
          direction: linearAngleDirection(angle(2 * Math.PI, 'rad')),
          stops: baseStops,
        }),
      );
      expect(radCase.direction).toEqual(linearAngleDirection(angle(0, 'rad')));

      const tinyPositive = createLinearGradient({
        id: 'lin-tiny',
        direction: linearAngleDirection(angle(1e-20, 'deg')),
        stops: baseStops,
      });
      expect(normalizeGradient(tinyPositive)).toBe(tinyPositive);

      const tinyNegative = expectIdempotent(
        createLinearGradient({
          id: 'lin-tiny-neg',
          direction: linearAngleDirection(angle(-1e-20, 'deg')),
          stops: baseStops,
        }),
      );
      expect(tinyNegative.direction).toEqual(linearAngleDirection(angle(0, 'deg')));
    });

    it('wraps conic angle into [0, fullTurn) without wrapping conic stop positions', () => {
      const conic = createConicGradient({
        id: 'conic-1',
        angle: angle(450, 'deg'),
        stops: [
          createColorStop({ id: 'c1', color: srgb(255, 0, 0), position: angle(-45, 'deg') }),
          createColorStop({ id: 'c2', color: srgb(0, 255, 0), position: angle(-0, 'deg') }),
          createColorStop({ id: 'c3', color: srgb(0, 0, 255), position: angle(360, 'deg') }),
          createColorStop({ id: 'c4', color: srgb(255, 255, 0), position: angle(405, 'deg') }),
        ],
      });

      const normalized = expectIdempotent(conic);
      expect(normalized.angle).toEqual(angle(90, 'deg'));
      expect(normalized.stops[0].position).toEqual(angle(-45, 'deg'));
      expect(normalized.stops[0]).toBe(conic.stops[0]);
      expect(Object.is(normalized.stops[1].position?.value, 0)).toBe(true);
      expect(normalized.stops[2].position).toEqual(angle(360, 'deg'));
      expect(normalized.stops[2]).toBe(conic.stops[2]);
      expect(normalized.stops[3].position).toEqual(angle(405, 'deg'));
    });

    it('respects normalizeAngles: false while still normalizing -0 to +0', () => {
      const linear = createLinearGradient({
        id: 'lin-no-wrap',
        direction: linearAngleDirection(angle(450, 'deg')),
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(100) }),
        ],
      });
      expect(normalizeGradient(linear, { normalizeAngles: false })).toBe(linear);

      const negZero = createLinearGradient({
        id: 'lin-neg-zero',
        direction: linearAngleDirection(angle(-0, 'deg')),
        stops: linear.stops,
      });
      const normalized = expectIdempotent(negZero, { normalizeAngles: false });
      expect(normalized).not.toBe(negZero);
      expect(
        normalized.direction?.kind === 'angle' && Object.is(normalized.direction.angle.value, 0),
      ).toBe(true);
    });
  });

  describe('color normalization and -0 cleanup', () => {
    it('clamps finite sRGB channels and wraps/clamps finite HSL channels while preserving decimals', () => {
      const linear = createLinearGradient({
        id: 'colors',
        stops: [
          createColorStop({
            id: 's1',
            color: srgb(-10, 127.5, 300, 1.5),
            position: percentage(0),
          }),
          createColorStop({
            id: 's2',
            color: hsl(360, 120, -5, -0.2),
            position: percentage(50),
          }),
          createColorStop({
            id: 's3',
            color: hsl(-30, 50, 50, 0.5),
            position: percentage(75),
          }),
          createColorStop({
            id: 's4',
            color: hsl(1e-20, 50, 50, 1),
            position: percentage(100),
          }),
        ],
      });

      const normalized = expectIdempotent(linear);
      expect(normalized.stops[0].kind === 'color' && normalized.stops[0].color).toEqual(
        srgb(0, 127.5, 255, 1),
      );
      expect(normalized.stops[1].kind === 'color' && normalized.stops[1].color).toEqual(
        hsl(0, 100, 0, 0),
      );
      expect(normalized.stops[2].kind === 'color' && normalized.stops[2].color).toEqual(
        hsl(330, 50, 50, 0.5),
      );
      // Tiny positive hue already within [0, 360) stays untouched and keeps reference identity
      expect(normalized.stops[3]).toBe(linear.stops[3]);
      expect(normalized.stops[3].kind === 'color' && normalized.stops[3].color).toEqual(
        hsl(1e-20, 50, 50, 1),
      );
    });

    it('respects clampColors: false and normalizes -0 on radial size and gradient position', () => {
      const radial = createRadialGradient({
        id: 'rad-neg-zero',
        shape: 'ellipse',
        size: ellipseRadialRadiiSize(length(-0, 'px'), percentage(-0)),
        position: gradientPosition(
          horizontalEdgeOffset('left', length(-0, 'px')),
          verticalEdgeOffset('top', percentage(-0)),
        ),
        stops: [
          createColorStop({ id: 'r1', color: srgb(300, -0, 0, 1.5), position: length(-0, 'px') }),
          createColorStop({ id: 'r2', color: hsl(400, 150, -10, -0), position: percentage(100) }),
        ],
      });

      const normalized = expectIdempotent(radial, { clampColors: false });
      expect(normalized.size?.kind === 'radii' && Object.is(normalized.size.x.value, 0)).toBe(true);
      expect(normalized.size?.kind === 'radii' && Object.is(normalized.size.y.value, 0)).toBe(true);
      expect(
        normalized.position?.x.kind === 'edge-offset' &&
          Object.is(normalized.position.x.offset.value, 0),
      ).toBe(true);
      expect(
        normalized.position?.y.kind === 'edge-offset' &&
          Object.is(normalized.position.y.offset.value, 0),
      ).toBe(true);
      expect(normalized.stops[0].kind === 'color' && normalized.stops[0].color).toEqual(
        srgb(300, 0, 0, 1.5),
      );
      expect(
        normalized.stops[0].kind === 'color' &&
          normalized.stops[0].color.space === 'srgb' &&
          Object.is(normalized.stops[0].color.g, 0),
      ).toBe(true);
      expect(normalized.stops[1].kind === 'color' && normalized.stops[1].color).toEqual(
        hsl(400, 150, -10, 0),
      );
      expect(
        normalized.stops[1].kind === 'color' && Object.is(normalized.stops[1].color.alpha, 0),
      ).toBe(true);
    });
  });

  describe('stop order normalization (sortStops defaults to false)', () => {
    it('does NOT reorder stops by default to preserve CSS Color Stop Fixup semantics', () => {
      const linear = createLinearGradient({
        id: 'default-no-sort',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(80) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(20) }),
        ],
      });

      const normalized = expectIdempotent(linear);
      expect(normalized).toBe(linear);
      expect(normalized.stops.map((stop) => stop.id)).toEqual(['s1', 's2']);
    });

    it('stably sorts comparable stops when sortStops: true is specified, preserving hard stops and original units', () => {
      const hardStopLinear = createLinearGradient({
        id: 'hard-stop',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(80) }),
          createColorStop({ id: 's2', color: srgb(0, 255, 0), position: percentage(50) }),
          createColorStop({ id: 's3', color: srgb(0, 0, 255), position: percentage(50) }),
          createColorStop({ id: 's4', color: srgb(255, 255, 0), position: percentage(20) }),
        ],
      });

      const sortedLinear = expectIdempotent(hardStopLinear, { sortStops: true });
      expect(sortedLinear.stops.map((stop) => stop.id)).toEqual(['s4', 's2', 's3', 's1']);
      // Preserves stop object references
      expect(sortedLinear.stops[0]).toBe(hardStopLinear.stops[3]);
      expect(sortedLinear.stops[1]).toBe(hardStopLinear.stops[1]);

      // Mixed absolute lengths (px, in, cm, pt, pc, mm) sorted without losing original units
      const absLengths = createLinearGradient({
        id: 'abs-len',
        stops: [
          createColorStop({ id: 'a1', color: srgb(255, 0, 0), position: length(2, 'in') }),
          createColorStop({ id: 'a2', color: srgb(0, 255, 0), position: length(96, 'px') }),
          createColorStop({ id: 'a3', color: srgb(0, 0, 255), position: length(72, 'pt') }),
          createColorStop({ id: 'a4', color: srgb(255, 255, 0), position: length(10, 'mm') }),
        ],
      });
      const sortedAbs = expectIdempotent(absLengths, { sortStops: true });
      expect(sortedAbs.stops.map((stop) => stop.id)).toEqual(['a4', 'a2', 'a3', 'a1']);
      expect(sortedAbs.stops[0].position).toEqual(length(10, 'mm'));
      expect(sortedAbs.stops[1].position).toEqual(length(96, 'px'));
      expect(sortedAbs.stops[2].position).toEqual(length(72, 'pt'));
      expect(sortedAbs.stops[3].position).toEqual(length(2, 'in'));

      // Mixed conic units (turn, %, deg, grad, rad) including exact tie 90deg === Math.PI/2 rad
      const conic = createConicGradient({
        id: 'conic-mixed',
        stops: [
          createColorStop({ id: 'c1', color: srgb(255, 0, 0), position: angle(0.75, 'turn') }),
          createColorStop({ id: 'c2', color: srgb(0, 255, 0), position: angle(90, 'deg') }),
          createColorStop({
            id: 'c3',
            color: srgb(0, 0, 255),
            position: angle(Math.PI / 2, 'rad'),
          }),
          createColorStop({ id: 'c4', color: srgb(255, 255, 0), position: percentage(50) }),
          createColorStop({ id: 'c5', color: srgb(0, 255, 255), position: angle(50, 'grad') }),
        ],
      });
      const sortedConic = expectIdempotent(conic, { sortStops: true });
      expect(sortedConic.stops.map((stop) => stop.id)).toEqual(['c5', 'c2', 'c3', 'c4', 'c1']);

      // Extreme magnitude Number.MAX_VALUE does not overflow during cross-unit sort
      const extreme = createConicGradient({
        id: 'conic-extreme',
        stops: [
          createColorStop({
            id: 'e1',
            color: srgb(255, 0, 0),
            position: angle(Number.MAX_VALUE, 'turn'),
          }),
          createColorStop({
            id: 'e2',
            color: srgb(0, 0, 255),
            position: angle(Number.MAX_VALUE, 'deg'),
          }),
        ],
      });
      const sortedExtreme = expectIdempotent(extreme, { sortStops: true });
      expect(sortedExtreme.stops.map((stop) => stop.id)).toEqual(['e2', 'e1']);
    });

    it('sorts only contiguous comparable segments and does not cross omitted positions or incomparable units', () => {
      // Contiguous comparable run surrounded by omitted positions IS sorted
      const surrounded = createLinearGradient({
        id: 'surrounded',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
          createColorStop({ id: 's2', color: srgb(255, 255, 0), position: percentage(80) }),
          createColorStop({ id: 's3', color: srgb(0, 0, 255), position: percentage(20) }),
          createColorStop({ id: 's4', color: srgb(0, 255, 0) }),
        ],
      });
      const sortedSurrounded = expectIdempotent(surrounded, { sortStops: true });
      expect(sortedSurrounded.stops.map((stop) => stop.id)).toEqual(['s1', 's3', 's2', 's4']);

      // Omitted position between two explicit stops acts as segment boundary
      const splitByOmitted = createLinearGradient({
        id: 'split-omitted',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(80) }),
          createColorStop({ id: 's2', color: srgb(255, 255, 0) }),
          createColorStop({ id: 's3', color: srgb(0, 0, 255), position: percentage(20) }),
        ],
      });
      expect(normalizeGradient(splitByOmitted, { sortStops: true })).toBe(splitByOmitted);

      // Mixed incomparable units (% vs px vs rem) sort only within each contiguous group
      const mixed = createLinearGradient({
        id: 'mixed-units',
        stops: [
          createColorStop({ id: 'm1', color: srgb(255, 0, 0), position: percentage(80) }),
          createColorStop({ id: 'm2', color: srgb(0, 255, 0), position: length(40, 'px') }),
          createColorStop({ id: 'm3', color: srgb(0, 0, 255), position: length(10, 'px') }),
          createColorStop({ id: 'm4', color: srgb(255, 255, 0), position: length(3, 'rem') }),
          createColorStop({ id: 'm5', color: srgb(0, 255, 255), position: length(1, 'rem') }),
        ],
      });
      const sortedMixed = expectIdempotent(mixed, { sortStops: true });
      expect(sortedMixed.stops.map((stop) => stop.id)).toEqual(['m1', 'm3', 'm2', 'm5', 'm4']);
    });

    it('protects ColorHint syntax AND neighbor ColorStop pairs when sortStops: true', () => {
      // Valid swap around hint: hint stays between the exact same pair {s1, s2}
      const validSwap = createLinearGradient({
        id: 'hint-valid-swap',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(80) }),
          createColorHint({ id: 'h1', position: percentage(50) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(20) }),
        ],
      });
      const sortedValidSwap = expectIdempotent(validSwap, { sortStops: true });
      expect(sortedValidSwap.stops.map((stop) => stop.id)).toEqual(['s2', 'h1', 's1']);

      // Sorting would move hint h1 from {s1, s2} to {s2, s3} even though syntactically valid -> MUST NOT reorder
      const hintJumpsPair = createLinearGradient({
        id: 'hint-jumps-pair',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(10) }),
          createColorHint({ id: 'h1', position: percentage(60) }),
          createColorStop({ id: 's2', color: srgb(255, 255, 0), position: percentage(40) }),
          createColorStop({ id: 's3', color: srgb(0, 0, 255), position: percentage(80) }),
        ],
      });
      expect(normalizeGradient(hintJumpsPair, { sortStops: true })).toBe(hintJumpsPair);

      // Sorting would replace h1's right neighbor from s2 to s3 -> MUST NOT reorder
      const hintNeighborReplaced = createLinearGradient({
        id: 'hint-neighbor-replaced',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(10) }),
          createColorHint({ id: 'h1', position: percentage(30) }),
          createColorStop({ id: 's2', color: srgb(255, 255, 0), position: percentage(70) }),
          createColorStop({ id: 's3', color: srgb(0, 0, 255), position: percentage(50) }),
        ],
      });
      expect(normalizeGradient(hintNeighborReplaced, { sortStops: true })).toBe(
        hintNeighborReplaced,
      );

      // Later stops swap while h1 remains between the exact same {s1, s2} pair -> allowed
      const hintPreservedLaterSwap = createLinearGradient({
        id: 'hint-preserved-later-swap',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(10) }),
          createColorHint({ id: 'h1', position: percentage(20) }),
          createColorStop({ id: 's2', color: srgb(255, 255, 0), position: percentage(30) }),
          createColorStop({ id: 's3', color: srgb(0, 255, 0), position: percentage(80) }),
          createColorStop({ id: 's4', color: srgb(0, 0, 255), position: percentage(60) }),
        ],
      });
      const sortedPreserved = expectIdempotent(hintPreservedLaterSwap, { sortStops: true });
      expect(sortedPreserved.stops.map((stop) => stop.id)).toEqual(['s1', 'h1', 's2', 's4', 's3']);

      // Sorting would place hint at index 0 -> MUST NOT reorder
      const hintToStart = createLinearGradient({
        id: 'hint-to-start',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(80) }),
          createColorHint({ id: 'h1', position: percentage(10) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(20) }),
        ],
      });
      expect(normalizeGradient(hintToStart, { sortStops: true })).toBe(hintToStart);

      // Equal position tie where stable sort would move hint to index 0 -> MUST NOT reorder
      const hintTieToStart = createLinearGradient({
        id: 'hint-tie-to-start',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(80) }),
          createColorHint({ id: 'h1', position: percentage(20) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(20) }),
        ],
      });
      expect(normalizeGradient(hintTieToStart, { sortStops: true })).toBe(hintTieToStart);

      // Pre-existing invalid leading hint must NOT be silently fixed by sorting
      const invalidLeadingHint = createLinearGradient({
        id: 'hint-already-leading',
        stops: [
          createColorHint({ id: 'h1', position: percentage(50) }),
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(80) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(20) }),
        ],
      });
      expect(normalizeGradient(invalidLeadingHint, { sortStops: true })).toBe(invalidLeadingHint);

      // Adjacent segment next to an out-of-segment hint must NOT change that hint's neighbor
      const boundaryHintChanged = createLinearGradient({
        id: 'boundary-hint-changed',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(80) }),
          createColorStop({ id: 's2', color: srgb(255, 255, 0), position: percentage(60) }),
          createColorHint({ id: 'h1', position: length(20, 'px') }),
          createColorStop({ id: 's3', color: srgb(0, 0, 255), position: length(40, 'px') }),
        ],
      });
      expect(normalizeGradient(boundaryHintChanged, { sortStops: true })).toBe(boundaryHintChanged);

      // Adjacent segment where the stop touching the out-of-segment hint stays put -> allowed
      const boundaryHintPreserved = createLinearGradient({
        id: 'boundary-hint-preserved',
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(80) }),
          createColorStop({ id: 's2', color: srgb(0, 255, 0), position: percentage(50) }),
          createColorStop({ id: 's3', color: srgb(255, 255, 0), position: percentage(90) }),
          createColorHint({ id: 'h1', position: length(20, 'px') }),
          createColorStop({ id: 's4', color: srgb(0, 0, 255), position: length(40, 'px') }),
        ],
      });
      const sortedBoundaryPreserved = expectIdempotent(boundaryHintPreserved, { sortStops: true });
      expect(sortedBoundaryPreserved.stops.map((stop) => stop.id)).toEqual([
        's2',
        's1',
        's3',
        'h1',
        's4',
      ]);
    });
  });

  describe('immutability, structural sharing, invalid-value preservation, and return types', () => {
    it('returns identical reference on no-op and shares unchanged nested references', () => {
      const direction = linearSideOrCornerDirection('bottom right');
      const s1 = createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(0) });
      const s2 = createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(100) });
      const linear = createLinearGradient({ id: 'noop', direction, stops: [s1, s2] });

      expect(normalizeGradient(linear)).toBe(linear);
      expect(normalizeGradient(linear, { sortStops: true })).toBe(linear);

      const radial = createRadialGradient({
        id: 'rad-share',
        shape: 'circle',
        size: radialExtentSize('farthest-corner'),
        position: gradientPosition(horizontalKeyword('center'), verticalKeyword('center')),
        stops: [createColorStop({ id: 'r1', color: srgb(300, 0, 0), position: percentage(0) }), s2],
      });
      const normalizedRadial = expectIdempotent(radial);
      expect(normalizedRadial).not.toBe(radial);
      expect(normalizedRadial.size).toBe(radial.size);
      expect(normalizedRadial.position).toBe(radial.position);
      expect(normalizedRadial.stops[1]).toBe(s2);
      // Original input is never mutated
      expect(radial.stops[0].kind === 'color' && radial.stops[0].color).toEqual(srgb(300, 0, 0));
    });

    it('preserves non-normalizable invalid values untouched without throwing', () => {
      const invalidRadial = createRadialGradient({
        id: 'invalid-radial',
        shape: 'circle',
        size: circleRadialRadiusSize(length(-25, 'px')),
        position: gradientPosition(
          positionValue(percentage(Number.NaN)),
          verticalKeyword('center'),
        ),
        stops: [
          createColorStop({
            id: 's1',
            color: srgb(Number.NaN, Number.POSITIVE_INFINITY, 300, 1),
            position: percentage(Number.NaN),
          }),
          createColorStop({
            id: 's2',
            color: srgb(0, 0, 255),
            position: percentage(100),
          }),
        ],
      });

      const normalized = expectIdempotent(invalidRadial, { sortStops: true });
      // Negative radial radius is preserved (not clamped)
      expect(normalized.size).toBe(invalidRadial.size);
      expect(normalized.size?.kind === 'length' && normalized.size.radius.value).toBe(-25);
      // NaN position is preserved
      expect(
        normalized.position?.x.kind === 'value' && Number.isNaN(normalized.position.x.value.value),
      ).toBe(true);
      // NaN / Infinity color channels stay intact while finite out-of-range channel (300) clamps
      expect(
        normalized.stops[0].kind === 'color' &&
          normalized.stops[0].color.space === 'srgb' &&
          Number.isNaN(normalized.stops[0].color.r),
      ).toBe(true);
      expect(
        normalized.stops[0].kind === 'color' &&
          normalized.stops[0].color.space === 'srgb' &&
          normalized.stops[0].color.g === Number.POSITIVE_INFINITY,
      ).toBe(true);
      expect(
        normalized.stops[0].kind === 'color' &&
          normalized.stops[0].color.space === 'srgb' &&
          normalized.stops[0].color.b,
      ).toBe(255);

      // Runtime-malformed gradient (e.g. non-object, sparse array) does not throw
      const sparseStops: unknown[] = [];
      sparseStops.length = 3;
      sparseStops[0] = createColorStop({
        id: 'a',
        color: srgb(300, 0, 0),
        position: percentage(50),
      });
      sparseStops[2] = createColorStop({
        id: 'b',
        color: srgb(0, 0, 255),
        position: percentage(10),
      });
      const sparseLinear: LinearGradient = {
        kind: 'linear',
        id: 'sparse',
        repeating: false,
        stops: sparseStops as LinearGradient['stops'],
      };
      const normalizedSparse = expectIdempotent(sparseLinear, { sortStops: true });
      expect(Object.hasOwn(normalizedSparse.stops, 1)).toBe(false);
      expect(normalizedSparse.stops[0].kind === 'color' && normalizedSparse.stops[0].color).toEqual(
        srgb(255, 0, 0),
      );
      expect(normalizeGradient(null as unknown as Gradient)).toBeNull();
    });

    it('preserves reference identity and idempotency without reallocating when runtime-invalid NaN appears directly in stops or geometry fields', () => {
      const validStop = createColorStop({
        id: 'valid',
        color: srgb(0, 0, 255),
        position: percentage(100),
      });

      const nanCases: readonly Gradient[] = [
        // NaN directly as a stop element & as stop.color / stop.position / hint.position
        {
          kind: 'linear',
          id: 'nan-stop-elem',
          repeating: false,
          stops: [
            Number.NaN as unknown as LinearGradient['stops'][number],
            {
              kind: 'color',
              id: 's-nan',
              color: Number.NaN as unknown as ReturnType<typeof srgb>,
              position: Number.NaN as unknown as ReturnType<typeof percentage>,
            },
            {
              kind: 'hint',
              id: 'h-nan',
              position: Number.NaN as unknown as ReturnType<typeof percentage>,
            },
            validStop,
          ],
        },
        // NaN as linear stops array itself and as direction / direction.angle
        {
          kind: 'linear',
          id: 'nan-linear-top',
          repeating: false,
          direction: Number.NaN as unknown as LinearGradient['direction'],
          stops: Number.NaN as unknown as LinearGradient['stops'],
        },
        {
          kind: 'linear',
          id: 'nan-linear-dir-angle',
          repeating: false,
          direction: {
            kind: 'angle',
            angle: Number.NaN as unknown as ReturnType<typeof angle>,
          },
          stops: [validStop],
        },
        // NaN in radial size / size.radius / size.radii / position / position.x / position.y
        {
          kind: 'radial',
          id: 'nan-radial-top',
          repeating: false,
          size: Number.NaN as unknown as RadialGradient['size'],
          position: Number.NaN as unknown as RadialGradient['position'],
          stops: [validStop],
        },
        {
          kind: 'radial',
          id: 'nan-radial-circle-radius',
          repeating: false,
          shape: 'circle',
          size: {
            kind: 'length',
            radius: Number.NaN as unknown as ReturnType<typeof length>,
          },
          position: {
            x: Number.NaN as unknown as NonNullable<RadialGradient['position']>['x'],
            y: {
              kind: 'value',
              value: Number.NaN as unknown as ReturnType<typeof percentage>,
            },
          },
          stops: [validStop],
        },
        {
          kind: 'radial',
          id: 'nan-radial-ellipse-radii',
          repeating: false,
          shape: 'ellipse',
          size: {
            kind: 'radii',
            x: Number.NaN as unknown as ReturnType<typeof percentage>,
            y: Number.NaN as unknown as ReturnType<typeof percentage>,
          },
          position: {
            x: {
              kind: 'edge-offset',
              edge: 'left',
              offset: Number.NaN as unknown as ReturnType<typeof percentage>,
            },
            y: {
              kind: 'edge-offset',
              edge: 'top',
              offset: Number.NaN as unknown as ReturnType<typeof percentage>,
            },
          },
          stops: [validStop],
        },
        // NaN in conic angle and position
        {
          kind: 'conic',
          id: 'nan-conic',
          repeating: false,
          angle: Number.NaN as unknown as ConicGradient['angle'],
          position: Number.NaN as unknown as ConicGradient['position'],
          stops: [Number.NaN as unknown as ConicGradient['stops'][number]],
        },
      ];

      for (const candidate of nanCases) {
        expect(normalizeGradient(candidate)).toBe(candidate);
        expect(normalizeGradient(candidate, { sortStops: true })).toBe(candidate);
      }

      // When a sibling field genuinely normalizes, NaN fields remain preserved, unchanged references stay shared, and result is strictly idempotent
      const mixedLinear: LinearGradient = {
        kind: 'linear',
        id: 'nan-with-normalizable-sibling',
        repeating: false,
        direction: linearAngleDirection(angle(450, 'deg')),
        stops: [
          Number.NaN as unknown as LinearGradient['stops'][number],
          {
            kind: 'color',
            id: 's-nan-pos',
            color: srgb(300, 0, 0),
            position: Number.NaN as unknown as ReturnType<typeof percentage>,
          },
          validStop,
        ],
      };

      const normalized = expectIdempotent(mixedLinear);
      expect(normalized).not.toBe(mixedLinear);
      expect(normalized.direction).toEqual(linearAngleDirection(angle(90, 'deg')));
      expect(Number.isNaN(normalized.stops[0] as unknown)).toBe(true);
      expect(normalized.stops[1].kind === 'color' && normalized.stops[1].color).toEqual(
        srgb(255, 0, 0),
      );
      expect(Number.isNaN(normalized.stops[1].position as unknown)).toBe(true);
      expect(normalized.stops[2]).toBe(validStop);
      expect(expectIdempotent(normalized, { sortStops: true })).toBe(normalized);

      // Angle normalization only while stops array contains NaN shares the original stops reference
      const linearAngleOnly: LinearGradient = {
        kind: 'linear',
        id: 'nan-stops-shared',
        repeating: false,
        direction: linearAngleDirection(angle(-90, 'deg')),
        stops: [Number.NaN as unknown as LinearGradient['stops'][number], validStop],
      };
      const normalizedAngleOnly = expectIdempotent(linearAngleOnly);
      expect(normalizedAngleOnly.direction).toEqual(linearAngleDirection(angle(270, 'deg')));
      expect(normalizedAngleOnly.stops).toBe(linearAngleOnly.stops);
    });

    it('preserves gradient variant types through GradientVariantOf without leaking literal tuple types', () => {
      const constLinear = {
        kind: 'linear',
        id: 'lin',
        repeating: false,
        stops: [
          {
            kind: 'color',
            id: 's1',
            color: { space: 'srgb', r: 255, g: 0, b: 0, alpha: 1 },
            position: { value: 0, unit: '%' },
          },
        ],
      } as const;

      const constCircle = {
        kind: 'radial',
        id: 'cir',
        repeating: false,
        shape: 'circle',
        stops: [],
      } as const;

      const constEllipse = {
        kind: 'radial',
        id: 'ell',
        repeating: false,
        shape: 'ellipse',
        stops: [],
      } as const;

      const constUnspecified = {
        kind: 'radial',
        id: 'uns',
        repeating: false,
        stops: [],
      } as const;

      const constConic = {
        kind: 'conic',
        id: 'con',
        repeating: false,
        stops: [],
      } as const;

      expectTypeOf(normalizeGradient(constLinear)).toEqualTypeOf<LinearGradient>();
      expectTypeOf(normalizeGradient(constCircle)).toEqualTypeOf<CircleRadialGradient>();
      expectTypeOf(normalizeGradient(constEllipse)).toEqualTypeOf<EllipseRadialGradient>();
      expectTypeOf(
        normalizeGradient(constUnspecified),
      ).toEqualTypeOf<UnspecifiedShapeRadialGradient>();
      expectTypeOf(normalizeGradient(constConic)).toEqualTypeOf<ConicGradient>();

      const asRadial = (g: RadialGradient): RadialGradient => g;
      const asGradient = (g: Gradient): Gradient => g;
      const radialUnion = asRadial(createRadialGradient({ id: 'ru', stops: [] }));
      const anyUnion = asGradient(radialUnion);
      expectTypeOf(normalizeGradient(radialUnion)).toEqualTypeOf<RadialGradient>();
      expectTypeOf(normalizeGradient(anyUnion)).toEqualTypeOf<Gradient>();
    });
  });
});
