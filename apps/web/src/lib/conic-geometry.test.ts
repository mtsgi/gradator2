import {
  angle,
  createColorHint,
  createColorStop,
  createConicGradient,
  createLinearGradient,
  createRadialGradient,
  gradientPosition,
  horizontalEdgeOffset,
  horizontalKeyword,
  length,
  linearAngleDirection,
  percentage,
  positionValue,
  radialExtentSize,
  srgb,
  verticalEdgeOffset,
  verticalKeyword,
  type AnglePercentage,
  type ColorStop,
  type ConicGradient,
} from '@gradator/core';
import { describe, expect, it } from 'vitest';
import {
  advanceConicStartAngleDrag,
  advanceConicStopDrag,
  buildConicRepeatingArc,
  compareConicPositions,
  computeConicGeometry,
  computeConicHandleLayout,
  computeConicRepeatingPeriodInfo,
  CONIC_COARSE_HANDLE_HIT_RADIUS,
  CONIC_FINE_HANDLE_HIT_RADIUS,
  conicPositionToDegrees,
  conicPositionToPercent,
  convertConicAngleUnit,
  convertConicPositionUnit,
  createConicPosition,
  createConicStartAngleDragTracker,
  createConicStopDragTracker,
  degreesToConicPosition,
  getConicSeamSide,
  inspectKindSwitchCompatibility,
  isConicPositionInRange,
  percentToConicPosition,
  pointOnConicRay,
  projectPointToConicRingPercent,
  snapConicUnitValue,
  TWO_PI,
  wrapAngleInUnit,
} from './conic-geometry.ts';

function makeConicStops(
  positions: readonly (AnglePercentage | undefined)[],
): readonly ColorStop<AnglePercentage>[] {
  return positions.map((pos, index) =>
    createColorStop<AnglePercentage>({
      id: `stop-${index + 1}`,
      color: srgb(56, 189, 248, 1),
      ...(pos !== undefined ? { position: pos } : {}),
    }),
  );
}

function makeConic(overrides: Partial<ConicGradient> = {}): ConicGradient {
  return createConicGradient({
    id: 'conic-test',
    angle: angle(0, 'deg'),
    position: gradientPosition(positionValue(percentage(50)), positionValue(percentage(50))),
    stops: makeConicStops([percentage(0), percentage(100)]),
    ...(overrides as object),
  });
}

function distanceBetween(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

describe('conic-geometry', () => {
  const desktopBox = { x: 110, y: 70, width: 260, height: 260 };
  const desktopStageW = 480;
  const desktopStageH = 400;

  describe('5-unit conversions, precision, and exact 2π rad preservation', () => {
    it('converts between all 5 conic units accurately and preserves exact 2π / π rad', () => {
      expect(conicPositionToPercent(percentage(25))).toBe(25);
      expect(conicPositionToPercent(angle(90, 'deg'))).toBe(25);
      expect(conicPositionToPercent(angle(100, 'grad'))).toBe(25);
      expect(conicPositionToPercent(angle(0.25, 'turn'))).toBe(25);
      expect(conicPositionToPercent(angle(Math.PI / 2, 'rad'))).toBeCloseTo(25, 10);

      expect(conicPositionToDegrees(percentage(50))).toBe(180);
      expect(conicPositionToDegrees(angle(200, 'grad'))).toBe(180);
      expect(conicPositionToDegrees(angle(0.5, 'turn'))).toBe(180);
      expect(conicPositionToDegrees(angle(Math.PI, 'rad'))).toBeCloseTo(180, 10);

      // Exact boundary conversions must keep 2*Math.PI (not rounded 6.2832 which exceeds 2π!)
      expect(percentToConicPosition(100, 'rad')).toEqual(angle(TWO_PI, 'rad'));
      expect(percentToConicPosition(50, 'rad')).toEqual(angle(Math.PI, 'rad'));
      expect(degreesToConicPosition(360, 'rad')).toEqual(angle(TWO_PI, 'rad'));
      expect(degreesToConicPosition(180, 'rad')).toEqual(angle(Math.PI, 'rad'));

      const converted100ToRad = convertConicPositionUnit(percentage(100), 'rad');
      expect(converted100ToRad).toEqual(angle(TWO_PI, 'rad'));
      expect(isConicPositionInRange(converted100ToRad!)).toBe(true);
      expect(getConicSeamSide(converted100ToRad!)).toBe('end');

      // Rounded 4-decimal display `6.2832rad` is strictly > 2π and therefore out-of-range
      expect(6.2832 > TWO_PI).toBe(true);
      expect(isConicPositionInRange(angle(6.2832, 'rad'))).toBe(false);
      expect(isConicPositionInRange(angle(TWO_PI, 'rad'))).toBe(true);
      expect(isConicPositionInRange(angle(0, 'rad'))).toBe(true);
      expect(isConicPositionInRange(angle(-0.0001, 'rad'))).toBe(false);

      // Converting 2*Math.PI rad back to other units returns exact period values
      expect(convertConicPositionUnit(angle(TWO_PI, 'rad'), '%')).toEqual(percentage(100));
      expect(convertConicPositionUnit(angle(TWO_PI, 'rad'), 'deg')).toEqual(angle(360, 'deg'));
      expect(convertConicPositionUnit(angle(TWO_PI, 'rad'), 'grad')).toEqual(angle(400, 'grad'));
      expect(convertConicPositionUnit(angle(TWO_PI, 'rad'), 'turn')).toEqual(angle(1, 'turn'));
    });

    it('guards against overflow and non-finite inputs across unit conversions', () => {
      expect(conicPositionToPercent(angle(Number.NaN, 'deg'))).toBeNull();
      expect(conicPositionToPercent(angle(Number.POSITIVE_INFINITY, 'turn'))).toBeNull();
      expect(conicPositionToPercent(angle(1e308, 'turn'))).toBeNull();
      expect(conicPositionToDegrees(angle(1e308, 'turn'))).toBeNull();
      expect(convertConicPositionUnit(angle(1e308, 'turn'), '%')).toBeNull();
      expect(convertConicAngleUnit(angle(1e308, 'turn'), 'deg')).toBeNull();
      expect(isConicPositionInRange(angle(Number.NaN, 'deg'))).toBe(false);
    });

    it('compares mixed-unit conic positions accurately without floating drift', () => {
      expect(compareConicPositions(angle(90, 'deg'), percentage(25))).toBe(0);
      expect(compareConicPositions(angle(100, 'grad'), angle(0.25, 'turn'))).toBe(0);
      expect(compareConicPositions(angle(Math.PI, 'rad'), percentage(50))).toBe(0);
      expect(compareConicPositions(angle(TWO_PI, 'rad'), percentage(100))).toBe(0);
      expect(compareConicPositions(angle(89.9, 'deg'), percentage(25))).toBe(-1);
      expect(compareConicPositions(angle(90.1, 'deg'), percentage(25))).toBe(1);
    });

    it('wraps start angles cleanly in all 4 angle units and snaps stop values with exact endpoints', () => {
      expect(wrapAngleInUnit(-90, 'deg')).toBe(270);
      expect(wrapAngleInUnit(360, 'deg')).toBe(0);
      expect(wrapAngleInUnit(-100, 'grad')).toBe(300);
      expect(wrapAngleInUnit(-0.25, 'turn')).toBe(0.75);
      expect(wrapAngleInUnit(TWO_PI, 'rad')).toBe(0);
      expect(wrapAngleInUnit(-Math.PI / 2, 'rad')).toBeCloseTo(1.5 * Math.PI, 10);

      expect(snapConicUnitValue(100, '%', { clamp: true, shiftKey: true })).toBe(100);
      expect(snapConicUnitValue(TWO_PI, 'rad', { clamp: true, shiftKey: true })).toBe(TWO_PI);
      expect(snapConicUnitValue(359.8, 'deg', { clamp: true, shiftKey: false })).toBe(360);
      expect(snapConicUnitValue(14, 'deg', { clamp: true, shiftKey: true })).toBe(15);
      expect(snapConicUnitValue(0.24, 'turn', { clamp: true, shiftKey: true })).toBe(0.25);
    });

    it('preserves full floating-point precision during explicit stop unit conversion for tiny, near-360deg, and out-of-range values', () => {
      // Tiny positive value: 0.001% -> 0.00001turn (must NOT round to 0turn!)
      const tinyTurn = convertConicPositionUnit(percentage(0.001), 'turn');
      expect(tinyTurn).toEqual(angle(0.00001, 'turn'));
      expect(tinyTurn!.value).toBeGreaterThan(0);
      expect(isConicPositionInRange(tinyTurn!)).toBe(true);
      expect(getConicSeamSide(tinyTurn!)).toBeNull();
      expect(compareConicPositions(tinyTurn!, angle(0, 'turn'))).toBe(1);
      expect(compareConicPositions(tinyTurn!, percentage(0.001))).toBe(0);

      const tinyRad = convertConicPositionUnit(percentage(0.001), 'rad');
      expect(tinyRad!.value).toBeCloseTo((0.001 / 100) * TWO_PI, 15);
      expect(tinyRad!.value).toBeGreaterThan(0);
      expect(isConicPositionInRange(tinyRad!)).toBe(true);

      // Near-100% / near-360deg value: 99.999% -> 0.99999turn (must NOT round to 1turn!)
      const nearFullTurn = convertConicPositionUnit(percentage(99.999), 'turn');
      expect(nearFullTurn!.unit).toBe('turn');
      expect(nearFullTurn!.value).toBeCloseTo(0.99999, 15);
      expect(nearFullTurn!.value).toBeLessThan(1);
      expect(isConicPositionInRange(nearFullTurn!)).toBe(true);
      expect(getConicSeamSide(nearFullTurn!)).toBeNull();
      expect(compareConicPositions(nearFullTurn!, angle(1, 'turn'))).toBe(-1);
      expect(compareConicPositions(nearFullTurn!, percentage(99.999))).toBe(0);

      const nearFullRad = convertConicPositionUnit(percentage(99.999), 'rad');
      expect(nearFullRad!.value).toBeLessThan(TWO_PI);
      expect(isConicPositionInRange(nearFullRad!)).toBe(true);
      expect(getConicSeamSide(nearFullRad!)).toBeNull();

      // Repeating period MUST remain active (split 2-segment arc) after converting 99.999% -> turn or rad!
      const periodAfterTurn = computeConicRepeatingPeriodInfo(
        makeConicStops([percentage(0), nearFullTurn!]),
      );
      expect(periodAfterTurn.status).toBe('active');
      const arcAfterTurn = buildConicRepeatingArc({ x: 200, y: 200 }, 100, 0, periodAfterTurn);
      expect(arcAfterTurn?.kind).toBe('arc');
      expect(arcAfterTurn?.segmentCount).toBe(2);

      // Slightly above 100% out-of-range: 100.001% -> 1.00001turn (must stay out-of-range, NOT round to 1turn!)
      const overFullTurn = convertConicPositionUnit(percentage(100.001), 'turn');
      expect(overFullTurn!.value).toBeCloseTo(1.00001, 15);
      expect(overFullTurn!.value).toBeGreaterThan(1);
      expect(isConicPositionInRange(overFullTurn!)).toBe(false);
      expect(compareConicPositions(overFullTurn!, angle(1, 'turn'))).toBe(1);

      const overFullRad = convertConicPositionUnit(percentage(100.001), 'rad');
      expect(overFullRad!.value).toBeGreaterThan(TWO_PI);
      expect(isConicPositionInRange(overFullRad!)).toBe(false);

      // Slightly below 0% out-of-range: -0.001% -> -0.00001turn (must stay out-of-range, NOT round to 0turn!)
      const belowZeroTurn = convertConicPositionUnit(percentage(-0.001), 'turn');
      expect(belowZeroTurn).toEqual(angle(-0.00001, 'turn'));
      expect(belowZeroTurn!.value).toBeLessThan(0);
      expect(isConicPositionInRange(belowZeroTurn!)).toBe(false);
      expect(compareConicPositions(belowZeroTurn!, angle(0, 'turn'))).toBe(-1);

      const belowZeroRad = convertConicPositionUnit(percentage(-0.001), 'rad');
      expect(belowZeroRad!.value).toBeLessThan(0);
      expect(isConicPositionInRange(belowZeroRad!)).toBe(false);

      // Exact reduced rational conversions & overflow fallback
      expect(convertConicPositionUnit(angle(108, 'deg'), '%')).toEqual(percentage(30));
      expect(convertConicPositionUnit(percentage(70), 'deg')).toEqual(angle(252, 'deg'));
      expect(convertConicPositionUnit(angle(1e308, 'deg'), '%')?.value).toBeCloseTo(
        (1e308 / 18) * 5,
        -295,
      );
    });

    it('preserves full precision during explicit start-angle unit conversion for tiny, near-360deg, and out-of-range angles', () => {
      // Tiny positive start angle: 0.001deg -> turn / rad / grad (never collapses to 0)
      const tinyDegToTurn = convertConicAngleUnit(angle(0.001, 'deg'), 'turn');
      expect(tinyDegToTurn!.value).toBeCloseTo(0.001 / 360, 15);
      expect(tinyDegToTurn!.value).toBeGreaterThan(0);

      const tinyDegToRad = convertConicAngleUnit(angle(0.001, 'deg'), 'rad');
      expect(tinyDegToRad!.value).toBeCloseTo((0.001 / 360) * TWO_PI, 15);
      expect(tinyDegToRad!.value).toBeGreaterThan(0);

      // Near-360deg start angle: 359.999deg -> turn / rad / grad (must stay < 1 full turn, NEVER wrap to 0!)
      const near360ToTurn = convertConicAngleUnit(angle(359.999, 'deg'), 'turn');
      expect(near360ToTurn!.value).toBeCloseTo(359.999 / 360, 15);
      expect(near360ToTurn!.value).toBeGreaterThan(0.99999);
      expect(near360ToTurn!.value).toBeLessThan(1);

      const near360ToRad = convertConicAngleUnit(angle(359.999, 'deg'), 'rad');
      expect(near360ToRad!.value).toBeCloseTo((359.999 / 360) * TWO_PI, 14);
      expect(near360ToRad!.value).toBeLessThan(TWO_PI);

      const near360ToGrad = convertConicAngleUnit(angle(359.999, 'deg'), 'grad');
      expect(near360ToGrad!.value).toBeCloseTo((359.999 * 10) / 9, 12);
      expect(near360ToGrad!.value).toBeLessThan(400);

      // Unnormalized / out-of-range start angles preserve their exact converted values
      const over360ToTurn = convertConicAngleUnit(angle(360.001, 'deg'), 'turn');
      expect(over360ToTurn!.value).toBeCloseTo(360.001 / 360, 15);
      expect(over360ToTurn!.value).toBeGreaterThan(1);

      const negTinyToTurn = convertConicAngleUnit(angle(-0.001, 'deg'), 'turn');
      expect(negTinyToTurn!.value).toBeCloseTo(-0.001 / 360, 15);
      expect(negTinyToTurn!.value).toBeLessThan(0);

      const exact360ToTurn = convertConicAngleUnit(angle(360, 'deg'), 'turn');
      expect(exact360ToTurn).toEqual(angle(1, 'turn'));
    });

    it('preserves mixed-unit hard-stop equality across non-terminating decimal and radian conversions', () => {
      // 10deg = 1/36 turn (0.027777777777777776turn): without 4-decimal rounding, stays strictly equal to 10deg
      const deg10 = angle(10, 'deg');
      const deg10AsTurn = convertConicPositionUnit(deg10, 'turn')!;
      const deg10AsPercent = convertConicPositionUnit(deg10, '%')!;
      const deg10AsGrad = convertConicPositionUnit(deg10, 'grad')!;
      const deg10AsRad = convertConicPositionUnit(deg10, 'rad')!;

      expect(compareConicPositions(deg10, deg10AsTurn)).toBe(0);
      expect(compareConicPositions(deg10, deg10AsPercent)).toBe(0);
      expect(compareConicPositions(deg10, deg10AsGrad)).toBe(0);
      expect(compareConicPositions(deg10, deg10AsRad)).toBe(0);
      expect(compareConicPositions(deg10AsTurn, deg10AsRad)).toBe(0);

      // 1rad converted to deg / turn / % / grad stays strictly equal to 1rad
      const rad1 = angle(1, 'rad');
      for (const targetUnit of ['%', 'deg', 'grad', 'turn'] as const) {
        const converted = convertConicPositionUnit(rad1, targetUnit)!;
        expect(compareConicPositions(rad1, converted)).toBe(0);
      }

      // Tiny & near-full mixed-unit hard stops stay equal to each other while remaining distinct from 0 / 1turn
      const tinyPct = percentage(0.001);
      const tinyTurn = convertConicPositionUnit(tinyPct, 'turn')!;
      expect(compareConicPositions(tinyPct, tinyTurn)).toBe(0);
      expect(compareConicPositions(tinyTurn, percentage(0))).toBe(1);

      const nearFullPct = percentage(99.999);
      const nearFullTurn = convertConicPositionUnit(nearFullPct, 'turn')!;
      expect(compareConicPositions(nearFullPct, nearFullTurn)).toBe(0);
      expect(compareConicPositions(nearFullTurn, percentage(100))).toBe(-1);
    });
  });

  describe('inspectKindSwitchCompatibility', () => {
    it('reports compatible when switching % stops between any kinds', () => {
      const linear = createLinearGradient({
        id: 'g1',
        direction: linearAngleDirection(angle(135, 'deg')),
        stops: [
          createColorStop({ id: 's1', color: srgb(56, 189, 248, 1), position: percentage(0) }),
          createColorStop({ id: 's2', color: srgb(139, 92, 246, 1), position: percentage(100) }),
        ],
      });
      const plan = inspectKindSwitchCompatibility(linear, 'conic');
      expect(plan.compatible).toBe(true);
      expect(plan.items).toEqual([]);
      expect(plan.recommendedStrategy).toBeNull();
      expect(plan.expectedGradient).toBe(linear);
    });

    it('lists ALL incompatible length ColorStops and ColorHints when switching Linear/Radial -> Conic', () => {
      const radial = createRadialGradient({
        id: 'rad-1',
        shape: 'ellipse',
        size: radialExtentSize('farthest-corner'),
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0, 1), position: length(20, 'px') }),
          createColorHint({ id: 'h1', position: length(60, 'px') }),
          createColorStop({ id: 's2', color: srgb(0, 255, 0, 1), position: percentage(50) }),
          createColorStop({ id: 's3', color: srgb(0, 0, 255, 1), position: length(4, 'rem') }),
        ],
      });

      const plan = inspectKindSwitchCompatibility(radial, 'conic');
      expect(plan.compatible).toBe(false);
      expect(plan.recommendedStrategy).toBe('drop');
      expect(plan.items).toHaveLength(3);
      expect(plan.items.map((item) => [item.stopId, item.action, item.beforeText])).toEqual([
        ['s1', 'omit-position', '20px'],
        ['h1', 'remove-hint', '60px'],
        ['s3', 'omit-position', '4rem'],
      ]);
    });

    it('lists ALL incompatible angle ColorStops and ColorHints when switching Conic -> Linear/Radial', () => {
      const conic = makeConic({
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0, 1), position: angle(90, 'deg') }),
          createColorHint({ id: 'h1', position: angle(0.5, 'turn') }),
          createColorStop({ id: 's2', color: srgb(0, 255, 0, 1), position: percentage(60) }),
          createColorStop({ id: 's3', color: srgb(0, 0, 255, 1), position: angle(400, 'grad') }),
        ],
      });

      const plan = inspectKindSwitchCompatibility(conic, 'linear');
      expect(plan.compatible).toBe(false);
      expect(plan.recommendedStrategy).toBe('convert-angle');
      expect(plan.hasOverflowConversion).toBe(false);
      expect(plan.items).toHaveLength(3);
      expect(
        plan.items.map((item) => [item.stopId, item.action, item.beforeText, item.afterText]),
      ).toEqual([
        ['s1', 'convert-to-percent', '90deg', '25%'],
        ['h1', 'convert-to-percent', '0.5turn', '50%'],
        ['s3', 'convert-to-percent', '400grad', '100%'],
      ]);
    });

    it('falls back to drop and updates ALL displayed items accurately when any angle stop overflows % conversion', () => {
      const conic = makeConic({
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0, 1), position: angle(90, 'deg') }),
          createColorHint({ id: 'h1', position: angle(0.5, 'turn') }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255, 1), position: angle(1e308, 'turn') }),
        ],
      });

      const plan = inspectKindSwitchCompatibility(conic, 'radial');
      expect(plan.compatible).toBe(false);
      expect(plan.hasOverflowConversion).toBe(true);
      expect(plan.recommendedStrategy).toBe('drop');
      // Because core's `drop` drops ALL incompatible angle stops/hints, none should display convert-to-percent
      expect(plan.items.map((item) => [item.stopId, item.action])).toEqual([
        ['s1', 'omit-position'],
        ['h1', 'remove-hint'],
        ['s2', 'omit-position'],
      ]);
    });
  });

  describe('computeConicGeometry', () => {
    it('resolves default, omitted, keyword, edge-offset, and px positions cleanly', () => {
      const bare = createConicGradient({
        id: 'bare',
        stops: makeConicStops([percentage(0), percentage(100)]),
      });
      const bareGeom = computeConicGeometry(bare, desktopBox, desktopStageW, desktopStageH);
      expect(bareGeom.calculable).toBe(true);
      if (!bareGeom.calculable) {
        throw new Error('Expected calculable geometry');
      }
      expect(bareGeom.startAngleDegrees).toBe(0);
      expect(bareGeom.isStartAngleOmitted).toBe(true);
      expect(bareGeom.center).toEqual({ x: 240, y: 200 });
      expect(bareGeom.positionX.isOmitted).toBe(true);
      expect(bareGeom.positionY.isOmitted).toBe(true);

      const edgeOffset = makeConic({
        angle: angle(0.25, 'turn'),
        position: gradientPosition(
          horizontalEdgeOffset('right', length(20, 'px')),
          verticalEdgeOffset('bottom', length(10, 'px')),
        ),
      });
      const offsetGeom = computeConicGeometry(edgeOffset, desktopBox, desktopStageW, desktopStageH);
      expect(offsetGeom.calculable).toBe(true);
      if (!offsetGeom.calculable) {
        throw new Error('Expected calculable edge-offset geometry');
      }
      expect(offsetGeom.startAngleDegrees).toBe(90);
      expect(offsetGeom.center).toEqual({ x: 110 + 260 - 20, y: 70 + 260 - 10 });
    });

    it('returns structured uncalculable reasons for unsupported relative units, invalid boxes, and non-finite angles', () => {
      const remCenter = makeConic({
        position: gradientPosition(positionValue(length(10, 'rem')), verticalKeyword('center')),
      });
      const remGeom = computeConicGeometry(remCenter, desktopBox, desktopStageW, desktopStageH);
      expect(remGeom).toEqual({
        calculable: false,
        reason: 'unsupported-unit',
        unsupportedUnits: ['rem'],
      });

      const invalidBox = computeConicGeometry(
        makeConic(),
        { x: 0, y: 0, width: 0, height: 200 },
        480,
        400,
      );
      expect(invalidBox.calculable).toBe(false);
      if (invalidBox.calculable) {
        throw new Error('Expected uncalculable invalid box');
      }
      expect(invalidBox.reason).toBe('invalid-box');

      const nanAngle = computeConicGeometry(
        makeConic({ angle: angle(Number.NaN, 'deg') }),
        desktopBox,
        desktopStageW,
        desktopStageH,
      );
      expect(nanAngle.calculable).toBe(false);
      if (nanAngle.calculable) {
        throw new Error('Expected uncalculable NaN angle');
      }
      expect(nanAngle.reason).toBe('non-finite');

      const narrow = computeConicGeometry(
        makeConic(),
        { x: 10, y: 10, width: 120, height: 120 },
        140,
        140,
      );
      expect(narrow.calculable).toBe(true);
      if (!narrow.calculable) {
        throw new Error('Expected calculable narrow stage');
      }
      expect(narrow.isStageTooNarrow).toBe(true);

      const outside = computeConicGeometry(
        makeConic({
          position: gradientPosition(horizontalKeyword('left'), positionValue(percentage(-200))),
        }),
        desktopBox,
        desktopStageW,
        desktopStageH,
      );
      expect(outside.calculable).toBe(true);
      if (!outside.calculable) {
        throw new Error('Expected calculable outside stage');
      }
      expect(outside.isCenterOutsideStage).toBe(true);
    });
  });

  describe('computeConicHandleLayout, 0%/100% separation, and post-clamp pairwise collision detection', () => {
    it('separates Center, Start Angle, 0%, and 100% radially with zero hit overlap on Desktop and Mobile (316px)', () => {
      // Desktop fine pointer (hitRadius = 18 -> minSeparation = 36)
      const desktopGeom = computeConicGeometry(
        makeConic(),
        desktopBox,
        desktopStageW,
        desktopStageH,
      );
      if (!desktopGeom.calculable) {
        throw new Error('Expected desktop geometry');
      }
      const desktopLayout = computeConicHandleLayout(
        desktopGeom,
        desktopBox,
        desktopStageW,
        desktopStageH,
        makeConicStops([percentage(0), percentage(100)]),
        'stop-1',
        { coarsePointer: false },
      );

      expect(desktopLayout.hasAnyCollision).toBe(false);
      expect(desktopLayout.collidingStopIds).toEqual([]);
      expect(desktopLayout.centerHandle.canDragOnCanvas).toBe(true);
      expect(desktopLayout.startAngleHandle.canDragOnCanvas).toBe(true);
      expect(desktopLayout.stopHandles).toHaveLength(2);
      const startHandle = desktopLayout.stopHandles.find((h) => h.id === 'stop-1');
      const endHandle = desktopLayout.stopHandles.find((h) => h.id === 'stop-2');
      expect(startHandle?.seamSide).toBe('start');
      expect(endHandle?.seamSide).toBe('end');
      expect(endHandle!.radius).toBeGreaterThan(startHandle!.radius);

      const desktopPoints = [
        desktopLayout.centerHandle.point,
        desktopLayout.startAngleHandle.handlePoint,
        ...desktopLayout.stopHandles.map((h) => h.handlePoint),
      ];
      for (let i = 0; i < desktopPoints.length; i += 1) {
        for (let j = i + 1; j < desktopPoints.length; j += 1) {
          expect(distanceBetween(desktopPoints[i], desktopPoints[j])).toBeGreaterThanOrEqual(
            CONIC_FINE_HANDLE_HIT_RADIUS * 2 - 1e-6,
          );
        }
      }

      // Mobile coarse pointer (360x316 stage, hitRadius = 22 -> minSeparation = 44) across every angle!
      const mobileBox = { x: 80, y: 58, width: 200, height: 200 };
      for (const deg of [0, 30, 45, 90, 135, 180, 225, 270, 315]) {
        const mobileGeom = computeConicGeometry(
          makeConic({ angle: angle(deg, 'deg') }),
          mobileBox,
          360,
          316,
        );
        if (!mobileGeom.calculable) {
          throw new Error('Expected mobile geometry');
        }
        const mobileLayout = computeConicHandleLayout(
          mobileGeom,
          mobileBox,
          360,
          316,
          makeConicStops([percentage(0), percentage(100)]),
          'stop-1',
          { coarsePointer: true },
        );
        expect(mobileLayout.hasAnyCollision).toBe(false);
        expect(mobileLayout.collidingStopIds).toEqual([]);
        const pts = [
          mobileLayout.centerHandle.point,
          mobileLayout.startAngleHandle.handlePoint,
          ...mobileLayout.stopHandles.map((h) => h.handlePoint),
        ];
        for (let i = 0; i < pts.length; i += 1) {
          expect(pts[i].x).toBeGreaterThanOrEqual(22 - 1e-6);
          expect(pts[i].x).toBeLessThanOrEqual(360 - 22 + 1e-6);
          expect(pts[i].y).toBeGreaterThanOrEqual(22 - 1e-6);
          expect(pts[i].y).toBeLessThanOrEqual(316 - 22 + 1e-6);
          for (let j = i + 1; j < pts.length; j += 1) {
            expect(distanceBetween(pts[i], pts[j])).toBeGreaterThanOrEqual(
              CONIC_COARSE_HANDLE_HIT_RADIUS * 2 - 1e-6,
            );
          }
        }
      }
    });

    it('detects actual-coordinate hit-area collisions AFTER clamping on cramped stages or near-edge centers and falls back cleanly', () => {
      // Case A: Compact 280px height coarse stage where 4 collinear 44px hit targets
      // cannot fit along the 0° ray (`halfH = 140`, max ray = `118px < 3 * 44 = 132px`)
      const tightBox = { x: 80, y: 40, width: 200, height: 200 };
      const tightMobileGeom = computeConicGeometry(
        makeConic({ angle: angle(0, 'deg') }),
        tightBox,
        360,
        280,
      );
      if (!tightMobileGeom.calculable) {
        throw new Error('Expected calculable tight geometry');
      }
      const tightLayout = computeConicHandleLayout(
        tightMobileGeom,
        tightBox,
        360,
        280,
        makeConicStops([percentage(0), percentage(100)]),
        'stop-1',
        { coarsePointer: true },
      );
      expect(tightLayout.hasAnyCollision).toBe(true);
      expect(tightLayout.collidingStopIds.length).toBeGreaterThan(0);
      expect(tightLayout.stopHandles.some((h) => h.hasCollision && !h.canDragOnCanvas)).toBe(true);

      // Case B: Desktop stage with center pushed near top edge (`at 50% 6%`) so top-ray clamping compresses handles
      const nearTopGeom = computeConicGeometry(
        makeConic({
          position: gradientPosition(positionValue(percentage(50)), positionValue(percentage(6))),
        }),
        desktopBox,
        desktopStageW,
        desktopStageH,
      );
      if (!nearTopGeom.calculable) {
        throw new Error('Expected near-top geometry');
      }
      const nearTopLayout = computeConicHandleLayout(
        nearTopGeom,
        desktopBox,
        desktopStageW,
        desktopStageH,
        makeConicStops([percentage(0), percentage(100)]),
        'stop-1',
        { coarsePointer: false },
      );
      expect(nearTopLayout.hasAnyCollision).toBe(true);
      const collidingHandles = nearTopLayout.stopHandles.filter((h) => h.hasCollision);
      expect(collidingHandles.length).toBeGreaterThan(0);
      for (const h of collidingHandles) {
        expect(h.canDragOnCanvas).toBe(false);
        expect(nearTopLayout.collidingStopIds).toContain(h.id);
      }

      // Case C: Desktop closely spaced stops where radial stacking reaches boundary and post-clamp collides
      const crowdedGeom = computeConicGeometry(
        makeConic(),
        desktopBox,
        desktopStageW,
        desktopStageH,
      );
      if (!crowdedGeom.calculable) {
        throw new Error('Expected desktop geometry');
      }
      const crowdedLayout = computeConicHandleLayout(
        crowdedGeom,
        desktopBox,
        desktopStageW,
        desktopStageH,
        makeConicStops([
          percentage(25),
          percentage(25.2),
          percentage(25.4),
          percentage(25.6),
          percentage(25.8),
          percentage(26),
        ]),
        'stop-1',
        { coarsePointer: false },
      );
      expect(crowdedLayout.hasAnyCollision).toBe(true);
      expect(crowdedLayout.collidingStopIds.length).toBeGreaterThan(0);
      // Every handle marked `hasCollision: true` must disable Canvas drag so user falls back to StopList
      const crowdedCollisions = crowdedLayout.stopHandles.filter((h) => h.hasCollision);
      expect(crowdedCollisions.length).toBeGreaterThan(0);
      for (const h of crowdedCollisions) {
        expect(h.canDragOnCanvas).toBe(false);
      }
    });

    it('separates out-of-range and omitted stops from Canvas stop handles while keeping exact 2π rad in-range', () => {
      const geom = computeConicGeometry(makeConic(), desktopBox, desktopStageW, desktopStageH);
      if (!geom.calculable) {
        throw new Error('Expected geometry');
      }
      const stops = makeConicStops([
        angle(-30, 'deg'),
        percentage(0),
        undefined,
        angle(TWO_PI, 'rad'),
        angle(6.2832, 'rad'),
        angle(420, 'deg'),
      ]);
      const layout = computeConicHandleLayout(
        geom,
        desktopBox,
        desktopStageW,
        desktopStageH,
        stops,
        null,
        { coarsePointer: false },
      );

      expect(layout.stopHandles.map((h) => h.id)).toEqual(['stop-2', 'stop-4']);
      expect(layout.stopHandles[1].seamSide).toBe('end');
      expect(layout.omittedStops.map((s) => s.id)).toEqual(['stop-3']);
      expect(layout.outOfRangeStops.map((s) => s.id)).toEqual(['stop-1', 'stop-5', 'stop-6']);
    });
  });

  describe('continuous unwrapped stop drag, seam clamping, and start-angle drag', () => {
    const center = { x: 240, y: 200 };

    it('clamps strictly at 0% and 100% across the 0°/360° seam without wrapping or jumping', () => {
      // Stop starts at 0% (0deg) with radial handle offset; grabbing at 0° ray and moving CCW into 350°..310° clamps to 0%
      const startPt = pointOnConicRay(center, 0, 100);
      const tracker = createConicStopDragTracker(0, '%', center, startPt);

      const ccw1 = advanceConicStopDrag(tracker, pointOnConicRay(center, 350, 100), false);
      expect(ccw1).toEqual(percentage(0));
      const ccw2 = advanceConicStopDrag(tracker, pointOnConicRay(center, 320, 100), false);
      expect(ccw2).toEqual(percentage(0));

      // Moving back CW past 0° to 36° unwinds smoothly to 10%
      const unwind1 = advanceConicStopDrag(tracker, pointOnConicRay(center, 355, 100), false);
      expect(unwind1).toEqual(percentage(0));
      const unwind2 = advanceConicStopDrag(tracker, pointOnConicRay(center, 36, 100), false);
      expect(unwind2).toEqual(percentage(10));

      // Continue all the way CW past 100% (360°) into 15° -> clamps strictly to 100% (never jumps to 0%)
      advanceConicStopDrag(tracker, pointOnConicRay(center, 150, 100), false);
      advanceConicStopDrag(tracker, pointOnConicRay(center, 260, 100), false);
      advanceConicStopDrag(tracker, pointOnConicRay(center, 350, 100), false);
      const cwPast = advanceConicStopDrag(tracker, pointOnConicRay(center, 15, 100), false);
      expect(cwPast).toEqual(percentage(100));
      const cwFurther = advanceConicStopDrag(tracker, pointOnConicRay(center, 45, 100), false);
      expect(cwFurther).toEqual(percentage(100));
    });

    it('preserves native unit (deg, rad, grad, turn) including exact 2π rad at 100% and ignores center deadzone', () => {
      const startPt = pointOnConicRay(center, 330, 100);
      const radTracker = createConicStopDragTracker(330, 'rad', center, startPt);

      // Deadzone (< 4px from center) must be ignored
      expect(
        advanceConicStopDrag(radTracker, { x: center.x + 1, y: center.y - 2 }, false),
      ).toBeNull();

      // Dragging CW past 360° clamps to exact 2*Math.PI rad
      const clampedRad = advanceConicStopDrag(radTracker, pointOnConicRay(center, 10, 100), false);
      expect(clampedRad).toEqual(angle(TWO_PI, 'rad'));
      expect(isConicPositionInRange(clampedRad!)).toBe(true);

      // Dragging a turn stop with off-center grab angle produces zero initial jump
      const grabbedOffset = pointOnConicRay(center, 95, 120);
      const turnTracker = createConicStopDragTracker(90, 'turn', center, grabbedOffset);
      const zeroMove = advanceConicStopDrag(turnTracker, grabbedOffset, false);
      expect(zeroMove).toEqual(angle(0.25, 'turn'));
      const quarterTurnMore = advanceConicStopDrag(
        turnTracker,
        pointOnConicRay(center, 185, 120),
        false,
      );
      expect(quarterTurnMore).toEqual(angle(0.5, 'turn'));
    });

    it('rotates start angle periodically across 360° while preserving its native AngleUnit', () => {
      const tracker = createConicStartAngleDragTracker(
        350,
        'deg',
        center,
        pointOnConicRay(center, 350, 50),
      );
      const wrapped = advanceConicStartAngleDrag(tracker, pointOnConicRay(center, 10, 50), false);
      expect(wrapped).toEqual(angle(10, 'deg'));

      const gradTracker = createConicStartAngleDragTracker(
        90,
        'grad',
        center,
        pointOnConicRay(center, 90, 50),
      );
      const nextGrad = advanceConicStartAngleDrag(
        gradTracker,
        pointOnConicRay(center, 180, 50),
        true,
      );
      expect(nextGrad).toEqual(angle(200, 'grad'));

      // Ring tap projection accounts for non-zero startAngleDegrees
      expect(
        projectPointToConicRingPercent(center, 90, pointOnConicRay(center, 180, 100), false),
      ).toBe(25);
    });
  });

  describe('computeConicRepeatingPeriodInfo & split-arc buildConicRepeatingArc', () => {
    const center = { x: 240, y: 200 };

    it('strictly distinguishes sub-full-turn arcs (including 359.99° / 359.999°) from exact full 360° turn', () => {
      // Exact full turn: 0%..100% and 0rad..2π rad
      const fullPercent = computeConicRepeatingPeriodInfo(
        makeConicStops([percentage(0), percentage(100)]),
      );
      expect(fullPercent.status).toBe('full');
      const fullArc = buildConicRepeatingArc(center, 100, 0, fullPercent);
      expect(fullArc).not.toBeNull();
      expect(fullArc?.kind).toBe('full-circle');
      expect(fullArc?.segmentCount).toBe(0);

      const fullRad = computeConicRepeatingPeriodInfo(
        makeConicStops([angle(0, 'rad'), angle(TWO_PI, 'rad')]),
      );
      expect(fullRad.status).toBe('full');

      // 359.99° MUST remain status='active' and render as a 2-segment SVG arc, NOT a closed full circle!
      const nearFull99 = computeConicRepeatingPeriodInfo(
        makeConicStops([angle(0, 'deg'), angle(359.99, 'deg')]),
      );
      expect(nearFull99.status).toBe('active');
      const nearFull99Arc = buildConicRepeatingArc(center, 100, 0, nearFull99);
      expect(nearFull99Arc).not.toBeNull();
      expect(nearFull99Arc?.kind).toBe('arc');
      expect(nearFull99Arc?.segmentCount).toBe(2);
      expect(nearFull99Arc?.pathD?.match(/\bA\b/g)).toHaveLength(2);

      // 359.999° also stays an active 2-segment split arc
      const nearFull999 = computeConicRepeatingPeriodInfo(
        makeConicStops([angle(0, 'deg'), angle(359.999, 'deg')]),
      );
      expect(nearFull999.status).toBe('active');
      const nearFull999Arc = buildConicRepeatingArc(center, 100, 0, nearFull999);
      expect(nearFull999Arc?.kind).toBe('arc');
      expect(nearFull999Arc?.segmentCount).toBe(2);
      expect(nearFull999Arc?.pathD?.match(/\bA\b/g)).toHaveLength(2);

      // <= 180° renders as a single SVG arc segment
      const quarter = computeConicRepeatingPeriodInfo(
        makeConicStops([percentage(0), percentage(25)]),
      );
      expect(quarter.status).toBe('active');
      const quarterArc = buildConicRepeatingArc(center, 100, 0, quarter);
      expect(quarterArc?.kind).toBe('arc');
      expect(quarterArc?.segmentCount).toBe(1);
      expect(quarterArc?.pathD?.match(/\bA\b/g)).toHaveLength(1);

      // > 180° and < 360° (e.g. 270°) renders as a 2-segment split arc
      const threeQuarter = computeConicRepeatingPeriodInfo(
        makeConicStops([percentage(0), percentage(75)]),
      );
      const threeQuarterArc = buildConicRepeatingArc(center, 100, 0, threeQuarter);
      expect(threeQuarterArc?.kind).toBe('arc');
      expect(threeQuarterArc?.segmentCount).toBe(2);
      expect(threeQuarterArc?.pathD?.match(/\bA\b/g)).toHaveLength(2);
    });

    it('handles degenerate, out-of-range, omitted-endpoint, fixup, and uncalculable repeating periods safely', () => {
      const degenerate = computeConicRepeatingPeriodInfo(
        makeConicStops([percentage(40), percentage(40)]),
      );
      expect(degenerate.status).toBe('degenerate');
      expect(degenerate.isDegenerate).toBe(true);
      expect(buildConicRepeatingArc(center, 100, 0, degenerate)).toBeNull();

      const outOfRangeLow = computeConicRepeatingPeriodInfo(
        makeConicStops([angle(-20, 'deg'), angle(90, 'deg')]),
      );
      expect(outOfRangeLow.status).toBe('out-of-range');
      expect(outOfRangeLow.isOutOfRange).toBe(true);
      expect(buildConicRepeatingArc(center, 100, 0, outOfRangeLow)).toBeNull();

      const outOfRangeHigh = computeConicRepeatingPeriodInfo(
        makeConicStops([percentage(0), percentage(150)]),
      );
      expect(outOfRangeHigh.status).toBe('out-of-range');

      // Omitted first/last stop resolves effectively without mutating source array
      const omittedStops = makeConicStops([undefined, percentage(40)]);
      const omittedPeriod = computeConicRepeatingPeriodInfo(omittedStops);
      expect(omittedPeriod.status).toBe('active');
      expect(omittedPeriod.startPercent).toBe(0);
      expect(omittedPeriod.endPercent).toBe(40);
      expect(omittedPeriod.usesEffectiveOmittedEndpoint).toBe(true);
      expect(omittedStops[0].position).toBeUndefined();

      // Fixup with intermediate stop earlier than first
      const fixup = computeConicRepeatingPeriodInfo(
        makeConicStops([percentage(30), percentage(10), percentage(60)]),
      );
      expect(fixup.status).toBe('active');
      expect(fixup.startPercent).toBe(30);
      expect(fixup.endPercent).toBe(60);
      expect(fixup.spanPercent).toBe(30);

      // Overflow / single stop -> uncalculable
      const overflow = computeConicRepeatingPeriodInfo(
        makeConicStops([angle(0, 'deg'), angle(1e308, 'turn')]),
      );
      expect(overflow.status).toBe('uncalculable');
      expect(buildConicRepeatingArc(center, 100, 0, overflow)).toBeNull();

      const single = computeConicRepeatingPeriodInfo(
        makeConicStops([createConicPosition(10, '%')]),
      );
      expect(single.status).toBe('uncalculable');
    });
  });
});
