import {
  circleRadialRadiusSize,
  createColorStop,
  createRadialGradient,
  ellipseRadialRadiiSize,
  gradientPosition,
  horizontalEdgeOffset,
  horizontalKeyword,
  length,
  percentage,
  positionValue,
  radialExtentSize,
  srgb,
  verticalKeyword,
  type ColorStop,
  type LengthPercentage,
  type RadialGradient,
} from '@gradator/core';
import { describe, expect, it } from 'vitest';
import {
  computeRadialGeometry,
  computeRadialHandleLayout,
  computeRelativeCenterDrag,
  computeRelativeRadiusDrag,
  computeRelativeStopDrag,
  convertCustomRadialSizeForShape,
  convertEllipseRadiusUnitExact,
  convertExtentToCustomSize,
  convertLengthToPxExact,
  getRadialHandleMetrics,
  projectPointToRadialStopPercent,
  RADIAL_MAX_SVG_ELLIPSE_RADIUS,
  resolveEffectiveRadialShape,
  resolveEffectiveRadialSize,
  resolveLengthToCssPx,
  resolveRadialPositionAxis,
} from './radial-geometry.ts';

function makeStops(percents: readonly number[]): readonly ColorStop<LengthPercentage>[] {
  return percents.map((pct, i) =>
    createColorStop({
      id: `stop-${i + 1}`,
      color: srgb(56, 189, 248, 1),
      position: percentage(pct),
    }),
  );
}

function makeRadial(overrides: Partial<RadialGradient> = {}): RadialGradient {
  return createRadialGradient({
    id: 'radial-test',
    shape: 'ellipse',
    size: radialExtentSize('farthest-corner'),
    position: gradientPosition(positionValue(percentage(50)), positionValue(percentage(50))),
    stops: makeStops([0, 100]),
    ...(overrides as object),
  });
}

describe('radial-geometry', () => {
  const box16x9 = { x: 80, y: 110, width: 320, height: 180 };
  const stageW = 480;
  const stageH = 400;

  describe('effective CSS defaults without mutating omitted models', () => {
    it('resolves omitted shape/size/position according to CSS Images spec', () => {
      const bare = createRadialGradient({
        id: 'bare',
        stops: makeStops([0, 100]),
      });
      expect(resolveEffectiveRadialShape(bare)).toBe('ellipse');
      expect(resolveEffectiveRadialSize(bare)).toEqual({
        kind: 'extent',
        extent: 'farthest-corner',
      });

      const singleLength = createRadialGradient({
        id: 'single-length',
        size: circleRadialRadiusSize(length(80, 'px')),
        stops: makeStops([0, 100]),
      });
      expect(resolveEffectiveRadialShape(singleLength)).toBe('circle');

      const geom = computeRadialGeometry(bare, box16x9, stageW, stageH);
      expect(geom.calculable).toBe(true);
      if (!geom.calculable) {
        throw new Error('Expected calculable geometry');
      }
      expect(geom.center).toEqual({ x: 240, y: 200 });
      expect(geom.positionX.isOmitted).toBe(true);
      expect(geom.positionY.isOmitted).toBe(true);
      expect(geom.canDragCenter).toBe(true);
      expect(geom.rx).toBeCloseTo(160 * Math.SQRT2, 6);
      expect(geom.ry).toBeCloseTo(90 * Math.SQRT2, 6);
    });
  });

  describe('4 extents × Circle / Ellipse (CSS Images 3 §3.2.2)', () => {
    it('computes Circle extents accurately on non-square box with off-center position', () => {
      // Box 320x180, center at (25%, 20%) => local (80, 36)
      // dxMin = min(80, 240) = 80, dxMax = 240
      // dyMin = min(36, 144) = 36, dyMax = 144
      const pos = gradientPosition(positionValue(percentage(25)), positionValue(percentage(20)));

      const cs = computeRadialGeometry(
        makeRadial({ shape: 'circle', size: radialExtentSize('closest-side'), position: pos }),
        box16x9,
        stageW,
        stageH,
      );
      const fs = computeRadialGeometry(
        makeRadial({ shape: 'circle', size: radialExtentSize('farthest-side'), position: pos }),
        box16x9,
        stageW,
        stageH,
      );
      const cc = computeRadialGeometry(
        makeRadial({ shape: 'circle', size: radialExtentSize('closest-corner'), position: pos }),
        box16x9,
        stageW,
        stageH,
      );
      const fc = computeRadialGeometry(
        makeRadial({ shape: 'circle', size: radialExtentSize('farthest-corner'), position: pos }),
        box16x9,
        stageW,
        stageH,
      );

      expect(cs.calculable && cs.rx).toBeCloseTo(36, 6);
      expect(cs.calculable && cs.ry).toBeCloseTo(36, 6);

      expect(fs.calculable && fs.rx).toBeCloseTo(240, 6);
      expect(fs.calculable && fs.ry).toBeCloseTo(240, 6);

      expect(cc.calculable && cc.rx).toBeCloseTo(Math.hypot(80, 36), 6);
      expect(cc.calculable && cc.ry).toBeCloseTo(Math.hypot(80, 36), 6);

      expect(fc.calculable && fc.rx).toBeCloseTo(Math.hypot(240, 144), 6);
      expect(fc.calculable && fc.ry).toBeCloseTo(Math.hypot(240, 144), 6);
    });

    it('computes Ellipse extents preserving side-ellipse aspect ratio for corner extents', () => {
      // Box 320x180, center at (25%, 20%) => local (80, 36)
      const pos = gradientPosition(positionValue(percentage(25)), positionValue(percentage(20)));

      const cs = computeRadialGeometry(
        makeRadial({ shape: 'ellipse', size: radialExtentSize('closest-side'), position: pos }),
        box16x9,
        stageW,
        stageH,
      );
      const fs = computeRadialGeometry(
        makeRadial({ shape: 'ellipse', size: radialExtentSize('farthest-side'), position: pos }),
        box16x9,
        stageW,
        stageH,
      );
      const cc = computeRadialGeometry(
        makeRadial({ shape: 'ellipse', size: radialExtentSize('closest-corner'), position: pos }),
        box16x9,
        stageW,
        stageH,
      );
      const fc = computeRadialGeometry(
        makeRadial({ shape: 'ellipse', size: radialExtentSize('farthest-corner'), position: pos }),
        box16x9,
        stageW,
        stageH,
      );

      if (!cs.calculable || !fs.calculable || !cc.calculable || !fc.calculable) {
        throw new Error('Expected all extents calculable');
      }

      expect(cs.rx).toBeCloseTo(80, 6);
      expect(cs.ry).toBeCloseTo(36, 6);

      expect(fs.rx).toBeCloseTo(240, 6);
      expect(fs.ry).toBeCloseTo(144, 6);

      // Closest corner (0, 0) lies exactly on ellipse (dxMin/rx)^2 + (dyMin/ry)^2 === 1
      expect(cc.rx).toBeCloseTo(80 * Math.SQRT2, 6);
      expect(cc.ry).toBeCloseTo(36 * Math.SQRT2, 6);
      expect((80 / cc.rx) ** 2 + (36 / cc.ry) ** 2).toBeCloseTo(1, 6);
      expect(cc.rx / cc.ry).toBeCloseTo(cs.rx / cs.ry, 6);

      // Farthest corner (320, 180) lies exactly on ellipse (dxMax/rx)^2 + (dyMax/ry)^2 === 1
      expect(fc.rx).toBeCloseTo(240 * Math.SQRT2, 6);
      expect(fc.ry).toBeCloseTo(144 * Math.SQRT2, 6);
      expect((240 / fc.rx) ** 2 + (144 / fc.ry) ** 2).toBeCloseTo(1, 6);
      expect(fc.rx / fc.ry).toBeCloseTo(fs.rx / fs.ry, 6);
    });

    it('handles centers outside the preview rectangle correctly', () => {
      // Center at (-25%, 125%) on 200x100 => local (-50, 125)
      // dxMin = 50, dxMax = 250; dyMin = 25, dyMax = 125
      const box = { x: 100, y: 100, width: 200, height: 100 };
      const pos = gradientPosition(positionValue(percentage(-25)), positionValue(percentage(125)));

      const circleFc = computeRadialGeometry(
        makeRadial({ shape: 'circle', size: radialExtentSize('farthest-corner'), position: pos }),
        box,
        500,
        500,
      );
      const ellipseCs = computeRadialGeometry(
        makeRadial({ shape: 'ellipse', size: radialExtentSize('closest-side'), position: pos }),
        box,
        500,
        500,
      );
      if (!circleFc.calculable || !ellipseCs.calculable) {
        throw new Error('Expected calculable');
      }

      expect(circleFc.isCenterOutsidePreview).toBe(true);
      expect(circleFc.isCenterOutsideStage).toBe(false);
      expect(circleFc.rx).toBeCloseTo(Math.hypot(250, 125), 6);

      expect(ellipseCs.rx).toBeCloseTo(50, 6);
      expect(ellipseCs.ry).toBeCloseTo(25, 6);
    });
  });

  describe('Custom sizes, units, keywords, edge-offsets, and zero/extreme/invalid cases', () => {
    it('resolves Ellipse % radii against preview width/height independently and absolute lengths accurately', () => {
      const geom = computeRadialGeometry(
        makeRadial({
          shape: 'ellipse',
          size: ellipseRadialRadiiSize(percentage(50), length(1, 'in')),
          position: gradientPosition(
            horizontalEdgeOffset('right', length(20, 'px')),
            verticalKeyword('bottom'),
          ),
        }),
        box16x9,
        stageW,
        stageH,
      );
      expect(geom.calculable).toBe(true);
      if (!geom.calculable) {
        throw new Error('Expected calculable');
      }
      expect(geom.localCenter.x).toBeCloseTo(300, 6);
      expect(geom.localCenter.y).toBeCloseTo(180, 6);
      expect(geom.rx).toBeCloseTo(160, 6); // 50% of 320px
      expect(geom.ry).toBeCloseTo(96, 6); // 1in = 96px
      // Non-% explicit position must NOT be dragged directly on Canvas to avoid silent overwrite
      expect(geom.canDragCenter).toBe(false);
      // Y is `in` (not `%` or `px`), so only X can be dragged on Canvas without overwriting units
      expect(geom.canDragRadiusX).toBe(true);
      expect(geom.canDragRadiusY).toBe(false);
      // Exact conversion to % is still available for `right 20px` and `bottom`
      expect(geom.positionX.canExactConvertToPercent).toBe(true);
      expect(geom.positionX.exactPercent).toBeCloseTo(93.75, 2);
      expect(geom.positionY.canExactConvertToPercent).toBe(true);
      expect(geom.positionY.exactPercent).toBe(100);
    });

    it('detects zero radius (degenerate) and restricts Canvas stop editing while keeping radius handles recoverable', () => {
      const zeroCircle = computeRadialGeometry(
        makeRadial({ shape: 'circle', size: circleRadialRadiusSize(length(0, 'px')) }),
        box16x9,
        stageW,
        stageH,
      );
      expect(zeroCircle.calculable).toBe(true);
      if (!zeroCircle.calculable) {
        throw new Error('Expected calculable');
      }
      expect(zeroCircle.isZeroRadiusX).toBe(true);
      expect(zeroCircle.isDegenerate).toBe(true);
      expect(zeroCircle.canEditStopsOnCanvas).toBe(false);
      expect(zeroCircle.canDragRadiusX).toBe(true);

      // Ellipse with center on left edge + closest-side => rx = 0, ry = 90
      const edgeEllipse = computeRadialGeometry(
        makeRadial({
          shape: 'ellipse',
          size: radialExtentSize('closest-side'),
          position: gradientPosition(horizontalKeyword('left'), verticalKeyword('center')),
        }),
        box16x9,
        stageW,
        stageH,
      );
      expect(edgeEllipse.calculable).toBe(true);
      if (!edgeEllipse.calculable) {
        throw new Error('Expected calculable');
      }
      expect(edgeEllipse.rx).toBe(0);
      expect(edgeEllipse.ry).toBe(90);
      expect(edgeEllipse.isZeroRadiusX).toBe(true);
      expect(edgeEllipse.isZeroRadiusY).toBe(false);
      expect(edgeEllipse.isDegenerate).toBe(true);
      expect(edgeEllipse.canEditStopsOnCanvas).toBe(false);
      expect(edgeEllipse.canDragRadiusX).toBe(true);
      expect(edgeEllipse.canDragRadiusY).toBe(true);
    });

    it('flags extreme radii and off-stage centers safely without NaN/Infinity', () => {
      const huge = computeRadialGeometry(
        makeRadial({
          shape: 'circle',
          size: circleRadialRadiusSize(length(RADIAL_MAX_SVG_ELLIPSE_RADIUS + 5000, 'px')),
        }),
        box16x9,
        stageW,
        stageH,
      );
      expect(huge.calculable && huge.isExtremeRadius).toBe(true);

      const offStage = computeRadialGeometry(
        makeRadial({
          position: gradientPosition(positionValue(percentage(400)), positionValue(percentage(50))),
        }),
        box16x9,
        stageW,
        stageH,
      );
      expect(offStage.calculable).toBe(true);
      if (!offStage.calculable) {
        throw new Error('Expected offStage to be calculable');
      }
      expect(offStage.isCenterOutsideStage).toBe(true);
      expect(offStage.canDragCenter).toBe(false);
      expect(offStage.canEditStopsOnCanvas).toBe(false);
    });

    it('rejects relative units, negative radii, and non-finite numbers without guessing', () => {
      expect(resolveLengthToCssPx(length(2, 'rem'))).toBeNull();
      expect(resolveLengthToCssPx(length(10, 'vw'))).toBeNull();
      expect(resolveLengthToCssPx(length(2.54, 'cm'))).toBeCloseTo(96, 6);

      const relRadius = computeRadialGeometry(
        makeRadial({ shape: 'circle', size: circleRadialRadiusSize(length(12, 'rem')) }),
        box16x9,
        stageW,
        stageH,
      );
      expect(relRadius.calculable).toBe(false);
      if (relRadius.calculable) {
        throw new Error('Expected relRadius to be uncalculable');
      }
      expect(relRadius.reason).toBe('unsupported-unit');
      expect(relRadius.unsupportedUnits).toEqual(['rem']);

      const relPosition = computeRadialGeometry(
        makeRadial({
          position: gradientPosition(
            horizontalEdgeOffset('right', length(3, 'em')),
            positionValue(percentage(50)),
          ),
        }),
        box16x9,
        stageW,
        stageH,
      );
      expect(relPosition.calculable).toBe(false);
      if (relPosition.calculable) {
        throw new Error('Expected relPosition to be uncalculable');
      }
      expect(relPosition.reason).toBe('unsupported-unit');
      expect(relPosition.unsupportedUnits).toEqual(['em']);

      const posAxisRel = resolveRadialPositionAxis(positionValue(length(4, 'vw')), 320, 'x');
      expect(posAxisRel.canExactConvertToPercent).toBe(false);
      expect(posAxisRel.exactPercent).toBeNull();
      expect(posAxisRel.unsupportedUnit).toBe('vw');

      const negRadius = computeRadialGeometry(
        makeRadial({ shape: 'circle', size: circleRadialRadiusSize(length(-10, 'px')) }),
        box16x9,
        stageW,
        stageH,
      );
      expect(negRadius.calculable).toBe(false);
      if (negRadius.calculable) {
        throw new Error('Expected negRadius to be uncalculable');
      }
      expect(negRadius.reason).toBe('negative-radius');

      const nanRadius = computeRadialGeometry(
        makeRadial({ shape: 'circle', size: circleRadialRadiusSize(length(Number.NaN, 'px')) }),
        box16x9,
        stageW,
        stageH,
      );
      expect(nanRadius.calculable).toBe(false);
      if (nanRadius.calculable) {
        throw new Error('Expected nanRadius to be uncalculable');
      }
      expect(nanRadius.reason).toBe('non-finite');
    });
  });

  describe('Extent -> Custom, Circle <-> Ellipse, and exact unit conversions (no guessing)', () => {
    it('converts Extent to Custom with Circle px (integer) and Ellipse % (2-decimal untouched axis)', () => {
      // 1:1 200x200 farthest-corner: rx = ry = 100 * sqrt(2) = 141.421356
      const circleCustom = convertExtentToCustomSize('circle', 141.421356, 141.421356, 200, 200);
      expect(circleCustom).toEqual({ kind: 'length', radius: { value: 141, unit: 'px' } });

      // Inspector switch for Ellipse -> both axes rounded to 2 decimals (70.71%)
      const ellipseInspect = convertExtentToCustomSize('ellipse', 141.421356, 141.421356, 200, 200);
      expect(ellipseInspect).toEqual({
        kind: 'radii',
        x: { value: 70.71, unit: '%' },
        y: { value: 70.71, unit: '%' },
      });

      // Dragging X axis to 60% keeps untouched Y axis at exact 70.71%
      const ellipseDragX = convertExtentToCustomSize('ellipse', 141.421356, 141.421356, 200, 200, {
        axis: 'x',
        value: percentage(60),
      });
      expect(ellipseDragX).toEqual({
        kind: 'radii',
        x: { value: 60, unit: '%' },
        y: { value: 70.71, unit: '%' },
      });
    });

    it('converts Custom Circle <-> Ellipse accurately and never guesses on mixed relative units', () => {
      // Circle -> Ellipse duplicates exact Length (preserving px or rem)
      expect(
        convertCustomRadialSizeForShape(
          circleRadialRadiusSize(length(120, 'px')),
          'ellipse',
          320,
          180,
        ),
      ).toEqual({
        size: { kind: 'radii', x: { value: 120, unit: 'px' }, y: { value: 120, unit: 'px' } },
        conversionKind: 'exact',
      });

      // Ellipse (50% of 320 = 160px, 50% of 180 = 90px) -> Circle: arithmetic mean round((160+90)/2) = 125px
      expect(
        convertCustomRadialSizeForShape(
          ellipseRadialRadiiSize(percentage(50), percentage(50)),
          'circle',
          320,
          180,
        ),
      ).toEqual({
        size: { kind: 'length', radius: { value: 125, unit: 'px' } },
        conversionKind: 'exact',
      });

      // Same relative length unit on both axes preserves unit without guessing px
      expect(
        convertCustomRadialSizeForShape(
          ellipseRadialRadiiSize(length(10, 'rem'), length(20, 'rem')),
          'circle',
          320,
          180,
        ),
      ).toEqual({
        size: { kind: 'length', radius: { value: 15, unit: 'rem' } },
        conversionKind: 'preserved-unit',
      });

      // Mixed unresolvable relative unit (rem + %) MUST NOT guess px; falls back to farthest-corner
      expect(
        convertCustomRadialSizeForShape(
          ellipseRadialRadiiSize(length(10, 'rem'), percentage(50)),
          'circle',
          320,
          180,
        ),
      ).toEqual({
        size: { kind: 'extent', extent: 'farthest-corner' },
        conversionKind: 'fallback-extent',
      });
    });

    it('distinguishes exact %/px/absolute-length conversion from forbidden relative-unit guessing', () => {
      expect(convertEllipseRadiusUnitExact(percentage(50), 'px', 320)).toEqual({
        value: 160,
        unit: 'px',
      });
      expect(convertEllipseRadiusUnitExact(length(160, 'px'), '%', 320)).toEqual({
        value: 50,
        unit: '%',
      });
      expect(convertEllipseRadiusUnitExact(length(1, 'in'), '%', 320)).toEqual({
        value: 30,
        unit: '%',
      });
      expect(convertEllipseRadiusUnitExact(length(10, 'rem'), 'px', 320)).toBeNull();
      expect(convertEllipseRadiusUnitExact(length(10, 'em'), '%', 320)).toBeNull();

      expect(convertLengthToPxExact(length(1, 'in'))).toEqual({ value: 96, unit: 'px' });
      expect(convertLengthToPxExact(length(10, 'rem'))).toBeNull();
    });
  });

  describe('handle hit-target disjointness, coarse 44px metrics, pin flip, and overlap detection', () => {
    it('keeps all handles strictly disjoint for both Fine (36px) and Coarse (44px) pointers even at 0% stop and narrow radius', () => {
      for (const coarsePointer of [false, true]) {
        const metrics = getRadialHandleMetrics(coarsePointer);
        expect(metrics.hitRadius * 2).toBe(coarsePointer ? 44 : 36);

        // Test both normal radius and tiny radius (5px) with 0% and 100% stops
        for (const radiusPx of [120, 5]) {
          const geom = computeRadialGeometry(
            makeRadial({
              shape: 'ellipse',
              size: ellipseRadialRadiiSize(length(radiusPx, 'px'), length(radiusPx, 'px')),
            }),
            box16x9,
            stageW,
            stageH,
          );
          if (!geom.calculable) {
            throw new Error('Expected calculable');
          }
          const layout = computeRadialHandleLayout(
            geom,
            stageW,
            stageH,
            makeStops([0, 100]),
            'stop-1',
            { coarsePointer },
          );
          const minDist = metrics.hitRadius * 2;
          const c = layout.centerHandle.point;
          const rxH = layout.radiusXHandle.handlePoint;
          const ryH = layout.radiusYHandle!.handlePoint;
          const s0 = layout.stopHandles.find((s) => s.id === 'stop-1')!.handlePoint;

          expect(Math.hypot(c.x - rxH.x, c.y - rxH.y)).toBeGreaterThanOrEqual(minDist);
          expect(Math.hypot(c.x - ryH.x, c.y - ryH.y)).toBeGreaterThanOrEqual(minDist);
          expect(Math.hypot(c.x - s0.x, c.y - s0.y)).toBeGreaterThanOrEqual(minDist);
          expect(Math.hypot(rxH.x - ryH.x, rxH.y - ryH.y)).toBeGreaterThanOrEqual(minDist);
          expect(layout.hasPostClampOverlap).toBe(false);
          expect(layout.radiusXHandle.hasMinStem).toBe(radiusPx < metrics.minRadiusStem);
        }
      }
    });

    it('flips Stop pin direction upward when bottom stage clamping would collide with Center', () => {
      // Place center right near the bottom of stage (y = stageH - 22 = 378 => local y = 268 on box y=110, h=180)
      const geom = computeRadialGeometry(
        makeRadial({
          shape: 'circle',
          size: circleRadialRadiusSize(length(80, 'px')),
          position: gradientPosition(positionValue(percentage(50)), positionValue(percentage(149))),
        }),
        box16x9,
        stageW,
        stageH,
      );
      if (!geom.calculable) {
        throw new Error('Expected calculable');
      }
      const layout = computeRadialHandleLayout(geom, stageW, stageH, makeStops([0, 100]), 'stop-1');
      expect(layout.stopPinDirection).toBe('up');
      expect(layout.stopPinY).toBeLessThan(layout.centerHandle.point.y);
      expect(Math.abs(layout.stopPinY - layout.centerHandle.point.y)).toBeGreaterThanOrEqual(36);
    });

    it('detects post-clamp overlap at extreme stage corner and detects identical/close hard stops with selected stop painted last', () => {
      // Center pinned near top-left corner of stage -> X radius & Y radius clamp right onto Center
      const cornerGeom = computeRadialGeometry(
        makeRadial({
          shape: 'ellipse',
          size: ellipseRadialRadiiSize(length(100, 'px'), length(100, 'px')),
          position: gradientPosition(
            positionValue(percentage(-20)),
            positionValue(percentage(-55)),
          ),
        }),
        box16x9,
        stageW,
        stageH,
      );
      if (!cornerGeom.calculable) {
        throw new Error('Expected calculable');
      }
      const cornerLayout = computeRadialHandleLayout(
        cornerGeom,
        stageW,
        stageH,
        makeStops([0, 50, 50, 100]),
        'stop-2',
      );
      expect(cornerLayout.radiusXHandle.isClamped).toBe(true);
      expect(cornerLayout.radiusXHandle.clampDirection).toBe('left');
      expect(cornerLayout.hasPostClampOverlap).toBe(true);
      expect(cornerLayout.hasOverlappingStops).toBe(true);
      expect(cornerLayout.overlappingStopIds).toContain('stop-2');
      expect(cornerLayout.overlappingStopIds).toContain('stop-3');
      // Selected stop-2 is painted last (on top)
      expect(cornerLayout.stopHandles[cornerLayout.stopHandles.length - 1].id).toBe('stop-2');
    });
  });

  describe('relative-delta drag math (zero jump across clamped / normal / min-stem transitions)', () => {
    it('computes continuous radius updates from frozen drag origin without jumps', () => {
      // Starting at narrow radius 10px (rendered with 40px min-stem), dragging left by 50px -> 60px
      const narrowOrigin = {
        startClientCoord: 200,
        startRadiusPx: 10,
        axisPreviewSize: 200,
        targetUnit: 'px' as const,
      };
      expect(computeRelativeRadiusDrag(narrowOrigin, 200, false)).toBe(10);
      expect(computeRelativeRadiusDrag(narrowOrigin, 150, false)).toBe(60);
      // Dragging right by 30px clamps cleanly to 0px
      expect(computeRelativeRadiusDrag(narrowOrigin, 230, false)).toBe(0);
      // Shift snaps px to 10px increments
      expect(computeRelativeRadiusDrag(narrowOrigin, 154, true)).toBe(60);

      // Starting from stage-clamped huge radius 300px (150% on 200px width), dragging right by 60px -> 240px (120%)
      const clampedOrigin = {
        startClientCoord: 20,
        startRadiusPx: 300,
        axisPreviewSize: 200,
        targetUnit: '%' as const,
      };
      expect(computeRelativeRadiusDrag(clampedOrigin, 80, false)).toBe(120);
      expect(computeRelativeRadiusDrag(clampedOrigin, 76, true)).toBe(120);
    });

    it('computes continuous relative center and stop drags accurately', () => {
      const centerOrigin = {
        startClientX: 240,
        startClientY: 200,
        startCenterXPct: 50,
        startCenterYPct: 50,
        previewRect: box16x9,
        stageWidth: stageW,
        stageHeight: stageH,
        stagePadding: 20,
      };
      // Move +32px right (+10% of 320), -18px up (-10% of 180)
      expect(computeRelativeCenterDrag(centerOrigin, 272, 182, false)).toEqual({
        xPercent: 60,
        yPercent: 40,
      });
      // Shift snaps to 5%
      expect(computeRelativeCenterDrag(centerOrigin, 278, 185, true)).toEqual({
        xPercent: 60,
        yPercent: 40,
      });

      // Stop relative drag + ray projection
      const stopOrigin = { startClientX: 240, startPercent: 0, startRxPx: 160 };
      expect(computeRelativeStopDrag(stopOrigin, 320, false)).toBe(50);
      expect(computeRelativeStopDrag(stopOrigin, 323, true)).toBe(50);
      expect(projectPointToRadialStopPercent(240, 160, 320, { clamp: true })).toBe(50);
    });
  });
});
