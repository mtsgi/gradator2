import { angle, linearAngleDirection, linearSideOrCornerDirection } from '@gradator/core';
import { describe, expect, it } from 'vitest';
import {
  CANVAS_ANGLE_HANDLE_OFFSET,
  CANVAS_ASPECT_RATIOS,
  CANVAS_HANDLE_HIT_RADIUS,
  CANVAS_STAGE_EDGE_PADDING,
  computeAngleFromCenter,
  computeCanvasPreviewRect,
  computeLinearGradientLine,
  distancePointToSegment,
  getStopPointOnLine,
  projectPointToLinearPercent,
  resolveLinearAngleDegrees,
  snapAngleDegrees,
  snapPercent,
} from './linear-geometry.ts';

describe('linear-geometry', () => {
  describe('computeLinearGradientLine (CSS Images spec)', () => {
    const rect = { x: 100, y: 50, width: 320, height: 180 };

    it('matches cardinal angles 0, 90, 180, 270deg exactly', () => {
      // 0deg: bottom -> top, length = H = 180
      const line0 = computeLinearGradientLine(rect, 0, 24);
      expect(line0).not.toBeNull();
      expect(line0!.length).toBeCloseTo(180, 6);
      expect(line0!.start.x).toBeCloseTo(260, 6);
      expect(line0!.start.y).toBeCloseTo(230, 6);
      expect(line0!.end.x).toBeCloseTo(260, 6);
      expect(line0!.end.y).toBeCloseTo(50, 6);
      expect(line0!.angleHandle.x).toBeCloseTo(260, 6);
      expect(line0!.angleHandle.y).toBeCloseTo(26, 6);
      expect(line0!.hasStartOvershoot).toBe(false);
      expect(line0!.hasEndOvershoot).toBe(false);

      // 90deg: left -> right, length = W = 320
      const line90 = computeLinearGradientLine(rect, 90, 24);
      expect(line90!.length).toBeCloseTo(320, 6);
      expect(line90!.start.x).toBeCloseTo(100, 6);
      expect(line90!.start.y).toBeCloseTo(140, 6);
      expect(line90!.end.x).toBeCloseTo(420, 6);
      expect(line90!.end.y).toBeCloseTo(140, 6);
      expect(line90!.angleHandle.x).toBeCloseTo(444, 6);
      expect(line90!.angleHandle.y).toBeCloseTo(140, 6);

      // 180deg: top -> bottom, length = H = 180
      const line180 = computeLinearGradientLine(rect, 180, 24);
      expect(line180!.length).toBeCloseTo(180, 6);
      expect(line180!.start.y).toBeCloseTo(50, 6);
      expect(line180!.end.y).toBeCloseTo(230, 6);
      expect(line180!.angleHandle.y).toBeCloseTo(254, 6);

      // 270deg: right -> left, length = W = 320
      const line270 = computeLinearGradientLine(rect, 270, 24);
      expect(line270!.length).toBeCloseTo(320, 6);
      expect(line270!.start.x).toBeCloseTo(420, 6);
      expect(line270!.end.x).toBeCloseTo(100, 6);
      expect(line270!.angleHandle.x).toBeCloseTo(76, 6);
    });

    it('computes diagonal length L = |W sin(theta)| + |H cos(theta)| and exterior overshoot on non-square boxes', () => {
      const line30 = computeLinearGradientLine(rect, 30, 24)!;
      const expectedLength =
        Math.abs(320 * Math.sin(Math.PI / 6)) + Math.abs(180 * Math.cos(Math.PI / 6));
      expect(line30.length).toBeCloseTo(expectedLength, 6);
      // 30deg on 16:9 projects well outside top/bottom edges
      expect(line30.end.y).toBeLessThan(rect.y);
      expect(line30.start.y).toBeGreaterThan(rect.y + rect.height);
      expect(line30.hasStartOvershoot).toBe(true);
      expect(line30.hasEndOvershoot).toBe(true);
      // Clipped inner segment stays on/inside the preview rectangle bounds
      expect(line30.innerEnd.y).toBeCloseTo(rect.y, 4);
      expect(line30.innerStart.y).toBeCloseTo(rect.y + rect.height, 4);

      // 135deg on 1:1 square starts exactly at top-left corner and ends at bottom-right corner
      const square = { x: 40, y: 40, width: 200, height: 200 };
      const line135 = computeLinearGradientLine(square, 135, 24)!;
      expect(line135.length).toBeCloseTo(200 * Math.SQRT2, 6);
      expect(line135.start.x).toBeCloseTo(40, 5);
      expect(line135.start.y).toBeCloseTo(40, 5);
      expect(line135.end.x).toBeCloseTo(240, 5);
      expect(line135.end.y).toBeCloseTo(240, 5);
      expect(line135.hasStartOvershoot).toBe(false);
      expect(line135.hasEndOvershoot).toBe(false);
    });

    it('returns null safely for zero-size or non-finite boxes', () => {
      expect(computeLinearGradientLine({ x: 0, y: 0, width: 0, height: 100 }, 135)).toBeNull();
      expect(computeLinearGradientLine({ x: 0, y: 0, width: 100, height: 0 }, 135)).toBeNull();
      expect(computeLinearGradientLine({ x: 0, y: 0, width: -10, height: 100 }, 135)).toBeNull();
      expect(
        computeLinearGradientLine({ x: Number.NaN, y: 0, width: 100, height: 100 }, 135),
      ).toBeNull();
    });
  });

  describe('stop placement & pointer projection round-trip', () => {
    it('projects stop coordinates back to their exact percentages across oblique angles and aspect ratios', () => {
      const boxes = [
        { x: 50, y: 50, width: 240, height: 240 },
        { x: 30, y: 60, width: 320, height: 180 },
        { x: 90, y: 20, width: 180, height: 320 },
      ];
      const angles = [0, 30, 45, 90, 135, 180, 215, 270, 315, 359];
      const percents = [0, 12.5, 50, 77.25, 100];

      for (const box of boxes) {
        for (const deg of angles) {
          const line = computeLinearGradientLine(box, deg)!;
          for (const pct of percents) {
            const pt = getStopPointOnLine(line, pct);
            // Moving perpendicular to the direction line must not change projection
            const perpPt = {
              x: pt.x - line.unitVector.y * 37,
              y: pt.y + line.unitVector.x * 37,
            };
            expect(projectPointToLinearPercent(line, pt)).toBeCloseTo(pct, 6);
            expect(projectPointToLinearPercent(line, perpPt)).toBeCloseTo(pct, 6);
          }
        }
      }
    });

    it('clamps projection to [0, 100] when clamp option is enabled', () => {
      const line = computeLinearGradientLine({ x: 100, y: 100, width: 200, height: 200 }, 90)!;
      expect(projectPointToLinearPercent(line, { x: 0, y: 200 })).toBeCloseTo(-50, 6);
      expect(projectPointToLinearPercent(line, { x: 0, y: 200 }, { clamp: true })).toBe(0);
      expect(projectPointToLinearPercent(line, { x: 400, y: 200 })).toBeCloseTo(150, 6);
      expect(projectPointToLinearPercent(line, { x: 400, y: 200 }, { clamp: true })).toBe(100);
    });
  });

  describe('computeCanvasPreviewRect (orbit containment, non-overlapping handles, resize safety)', () => {
    it('keeps 100% stop and angle handle hit circles strictly disjoint and inside stage for all 360deg across desktop & mobile', () => {
      expect(CANVAS_ANGLE_HANDLE_OFFSET).toBeGreaterThan(CANVAS_HANDLE_HIT_RADIUS * 2);

      const stages = [
        { width: 820, height: 440 },
        { width: 640, height: 340 },
        { width: 357, height: 280 },
      ];

      for (const stage of stages) {
        for (const ratio of CANVAS_ASPECT_RATIOS) {
          const box = computeCanvasPreviewRect(stage.width, stage.height, ratio, {
            angleHandleOffset: CANVAS_ANGLE_HANDLE_OFFSET,
            edgePadding: CANVAS_STAGE_EDGE_PADDING,
          });

          expect(box.width).toBeGreaterThan(0);
          expect(box.height).toBeGreaterThan(0);
          expect(box.x + box.width / 2).toBeCloseTo(stage.width / 2, 5);
          expect(box.y + box.height / 2).toBeCloseTo(stage.height / 2, 5);

          for (let deg = 0; deg < 360; deg += 5) {
            const line = computeLinearGradientLine(box, deg, CANVAS_ANGLE_HANDLE_OFFSET)!;

            // 100% stop hit circle and angle handle hit circle must NEVER overlap (including 135deg)
            const centerDistance = Math.hypot(
              line.angleHandle.x - line.end.x,
              line.angleHandle.y - line.end.y,
            );
            expect(centerDistance).toBeCloseTo(CANVAS_ANGLE_HANDLE_OFFSET, 5);
            expect(centerDistance).toBeGreaterThan(CANVAS_HANDLE_HIT_RADIUS * 2);

            // Full hit circle (center ± CANVAS_HANDLE_HIT_RADIUS) stays inside stage
            for (const pt of [line.start, line.end, line.angleHandle]) {
              expect(pt.x - CANVAS_HANDLE_HIT_RADIUS).toBeGreaterThanOrEqual(0);
              expect(pt.x + CANVAS_HANDLE_HIT_RADIUS).toBeLessThanOrEqual(stage.width);
              expect(pt.y - CANVAS_HANDLE_HIT_RADIUS).toBeGreaterThanOrEqual(0);
              expect(pt.y + CANVAS_HANDLE_HIT_RADIUS).toBeLessThanOrEqual(stage.height);
            }
          }
        }
      }
    });

    it('computes accurate point-to-segment distance for direction-line release bounds', () => {
      const start = { x: 100, y: 100 };
      const end = { x: 200, y: 100 };
      expect(distancePointToSegment({ x: 150, y: 100 }, start, end)).toBe(0);
      expect(distancePointToSegment({ x: 150, y: 108 }, start, end)).toBe(8);
      expect(distancePointToSegment({ x: 80, y: 100 }, start, end)).toBe(20);
      expect(distancePointToSegment({ x: 230, y: 140 }, start, end)).toBeCloseTo(50, 6);
    });

    it('handles zero-size and tiny stages without NaN or negative dimensions', () => {
      expect(computeCanvasPreviewRect(0, 300, '1:1')).toEqual({ x: 0, y: 0, width: 0, height: 0 });
      expect(computeCanvasPreviewRect(300, 0, '16:9')).toEqual({ x: 0, y: 0, width: 0, height: 0 });
      const tiny = computeCanvasPreviewRect(40, 40, '1:1', {
        angleHandleOffset: 24,
        edgePadding: 20,
      });
      expect(tiny.width).toBeGreaterThan(0);
      expect(tiny.height).toBeGreaterThan(0);
      expect(tiny.width).toBeLessThanOrEqual(40);
    });
  });

  describe('computeAngleFromCenter, resolveLinearAngleDegrees, and snapping', () => {
    it('computes clockwise CSS angles from center (0=up, 90=right, 180=down, 270=left)', () => {
      const center = { x: 200, y: 200 };
      expect(computeAngleFromCenter(center, { x: 200, y: 100 })).toBeCloseTo(0, 6);
      expect(computeAngleFromCenter(center, { x: 300, y: 100 })).toBeCloseTo(45, 6);
      expect(computeAngleFromCenter(center, { x: 300, y: 200 })).toBeCloseTo(90, 6);
      expect(computeAngleFromCenter(center, { x: 300, y: 300 })).toBeCloseTo(135, 6);
      expect(computeAngleFromCenter(center, { x: 200, y: 300 })).toBeCloseTo(180, 6);
      expect(computeAngleFromCenter(center, { x: 100, y: 200 })).toBeCloseTo(270, 6);
      // Coincident point falls back cleanly
      expect(computeAngleFromCenter(center, center, 135)).toBe(135);
    });

    it('resolves omitted, non-deg angle units, and side-or-corner directions per CSS spec', () => {
      expect(resolveLinearAngleDegrees(undefined, 200, 100)).toBe(180);
      expect(resolveLinearAngleDegrees(linearAngleDirection(angle(0.25, 'turn')), 200, 100)).toBe(
        90,
      );
      expect(resolveLinearAngleDegrees(linearAngleDirection(angle(200, 'grad')), 200, 100)).toBe(
        180,
      );
      expect(
        resolveLinearAngleDegrees(linearAngleDirection(angle(Math.PI / 2, 'rad')), 200, 100),
      ).toBeCloseTo(90, 6);

      expect(resolveLinearAngleDegrees(linearSideOrCornerDirection('top'), 320, 180)).toBe(0);
      expect(resolveLinearAngleDegrees(linearSideOrCornerDirection('right'), 320, 180)).toBe(90);
      expect(resolveLinearAngleDegrees(linearSideOrCornerDirection('bottom'), 320, 180)).toBe(180);
      expect(resolveLinearAngleDegrees(linearSideOrCornerDirection('left'), 320, 180)).toBe(270);
      expect(
        resolveLinearAngleDegrees(linearSideOrCornerDirection('top right'), 200, 200),
      ).toBeCloseTo(45, 6);
      // Non-square magic corner: atan2(H, W)
      const expectedTopRight = (Math.atan2(180, 320) * 180) / Math.PI;
      expect(
        resolveLinearAngleDegrees(linearSideOrCornerDirection('top right'), 320, 180),
      ).toBeCloseTo(expectedTopRight, 6);
      expect(
        resolveLinearAngleDegrees(linearSideOrCornerDirection('bottom right'), 320, 180),
      ).toBeCloseTo(180 - expectedTopRight, 6);
    });

    it('snaps angles into [0, 360) and percentages into [0, 100]', () => {
      expect(snapAngleDegrees(358, 15)).toBe(0);
      expect(snapAngleDegrees(7.4, 15)).toBe(0);
      expect(snapAngleDegrees(7.6, 15)).toBe(15);
      expect(snapAngleDegrees(-1, 1)).toBe(359);
      expect(snapAngleDegrees(359.6, 1)).toBe(0);

      expect(snapPercent(12.4, 5)).toBe(10);
      expect(snapPercent(12.6, 5)).toBe(15);
      expect(snapPercent(-8, 5)).toBe(0);
      expect(snapPercent(104, 5)).toBe(100);
    });
  });
});
