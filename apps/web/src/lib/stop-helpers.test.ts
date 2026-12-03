import { createColorHint, createColorStop, hsl, length, percentage, srgb } from '@gradator/core';
import { describe, expect, it } from 'vitest';
import {
  canReorderStopWithNeighbor,
  computeRepeatingPeriodInfo,
  computeReorderedStopIndex,
  planStopAdditionAtPercent,
  planStopAdditionNearSelected,
  resolveNextSelectedStopIdAfterRemove,
} from './stop-helpers.ts';

describe('stop-helpers', () => {
  const red = srgb(255, 0, 0, 1);
  const green = srgb(0, 255, 0, 1);
  const blue = hsl(220, 80, 50, 0.75);

  describe('computeReorderedStopIndex', () => {
    it('moves a stop strictly past crossed neighbors while keeping equal positions stable', () => {
      const stops = [
        createColorStop({ id: 'a', color: red, position: percentage(0) }),
        createColorStop({ id: 'b', color: green, position: percentage(50) }),
        createColorStop({ id: 'c', color: blue, position: percentage(100) }),
      ];

      // Reaching exact 50% does not cross b@50%
      expect(computeReorderedStopIndex(stops, 'a', 50)).toBe(0);
      // Crossing strictly past 50% moves a after b
      expect(computeReorderedStopIndex(stops, 'a', 51)).toBe(1);
      // Crossing strictly past 100% moves a to end
      expect(computeReorderedStopIndex(stops, 'a', 100)).toBe(1);
      expect(computeReorderedStopIndex(stops, 'c', 50)).toBe(2);
      expect(computeReorderedStopIndex(stops, 'c', 49)).toBe(1);
      expect(computeReorderedStopIndex(stops, 'c', 0)).toBe(1);
    });

    it('preserves hard-stop ordering without flickering on ties', () => {
      const stops = [
        createColorStop({ id: 'a', color: red, position: percentage(50) }),
        createColorStop({ id: 'b', color: blue, position: percentage(50) }),
      ];
      expect(computeReorderedStopIndex(stops, 'a', 50)).toBe(0);
      expect(computeReorderedStopIndex(stops, 'b', 50)).toBe(1);
      expect(computeReorderedStopIndex(stops, 'a', 51)).toBe(1);
      expect(computeReorderedStopIndex(stops, 'b', 49)).toBe(0);
    });

    it('never crosses ColorHint, omitted-position, or non-percentage stops', () => {
      const stopsWithHint = [
        createColorStop({ id: 'a', color: red, position: percentage(0) }),
        createColorHint({ id: 'h1', position: percentage(30) }),
        createColorStop({ id: 'b', color: green, position: percentage(60) }),
      ];
      expect(computeReorderedStopIndex(stopsWithHint, 'a', 80)).toBe(0);

      const stopsWithPx = [
        createColorStop({ id: 'a', color: red, position: percentage(0) }),
        createColorStop({ id: 'px', color: green, position: length(40, 'px') }),
        createColorStop({ id: 'b', color: blue, position: percentage(80) }),
      ];
      expect(computeReorderedStopIndex(stopsWithPx, 'a', 90)).toBe(0);

      const stopsWithOmitted = [
        createColorStop({ id: 'a', color: red, position: percentage(0) }),
        createColorStop({ id: 'omitted', color: green }),
        createColorStop({ id: 'b', color: blue, position: percentage(80) }),
      ];
      expect(computeReorderedStopIndex(stopsWithOmitted, 'a', 90)).toBe(0);
    });
  });

  describe('planStopAdditionAtPercent & planStopAdditionNearSelected', () => {
    it('copies nearest preceding stop color verbatim (preserving color space and alpha)', () => {
      const stops = [
        createColorStop({ id: 'a', color: red, position: percentage(10) }),
        createColorStop({ id: 'b', color: blue, position: percentage(60) }),
        createColorStop({ id: 'c', color: green, position: percentage(90) }),
      ];

      // Between a and b -> copies a (srgb)
      const mid1 = planStopAdditionAtPercent(stops, 35, 'b');
      expect(mid1).toEqual({ percent: 35, index: 1, color: red });

      // Between b and c -> copies b (hsl with alpha 0.75)
      const mid2 = planStopAdditionAtPercent(stops, 75, 'a');
      expect(mid2).toEqual({ percent: 75, index: 2, color: blue });

      // Before first stop -> copies first stop
      const beforeFirst = planStopAdditionAtPercent(stops, 2, 'c');
      expect(beforeFirst).toEqual({ percent: 2, index: 0, color: red });
    });

    it('adds near selected stop at midpoint with selected stop color verbatim', () => {
      const stops = [
        createColorStop({ id: 'a', color: red, position: percentage(0) }),
        createColorStop({ id: 'b', color: blue, position: percentage(100) }),
      ];

      const fromFirst = planStopAdditionNearSelected(stops, 'a');
      expect(fromFirst).toEqual({ percent: 50, index: 1, color: red });

      // When last stop is selected, uses midpoint with previous stop and copies selected color
      const fromLast = planStopAdditionNearSelected(stops, 'b');
      expect(fromLast).toEqual({ percent: 50, index: 1, color: blue });
    });
  });

  describe('resolveNextSelectedStopIdAfterRemove & hard-stop reorder', () => {
    it('selects next stop on removal, or previous when removing last', () => {
      const stops = [
        createColorStop({ id: 's1', color: red, position: percentage(0) }),
        createColorStop({ id: 's2', color: green, position: percentage(50) }),
        createColorStop({ id: 's3', color: blue, position: percentage(100) }),
      ];
      expect(resolveNextSelectedStopIdAfterRemove(stops, 's1')).toBe('s2');
      expect(resolveNextSelectedStopIdAfterRemove(stops, 's2')).toBe('s3');
      expect(resolveNextSelectedStopIdAfterRemove(stops, 's3')).toBe('s2');
    });

    it('allows neighbor reorder only when adjacent stops share the exact same percentage', () => {
      const stops = [
        createColorStop({ id: 's1', color: red, position: percentage(0) }),
        createColorStop({ id: 's2', color: green, position: percentage(50) }),
        createColorStop({ id: 's3', color: blue, position: percentage(50) }),
        createColorStop({ id: 's4', color: red, position: percentage(100) }),
      ];
      expect(canReorderStopWithNeighbor(stops, 's1', 'next')).toBe(false);
      expect(canReorderStopWithNeighbor(stops, 's2', 'prev')).toBe(false);
      expect(canReorderStopWithNeighbor(stops, 's2', 'next')).toBe(true);
      expect(canReorderStopWithNeighbor(stops, 's3', 'prev')).toBe(true);
      expect(canReorderStopWithNeighbor(stops, 's3', 'next')).toBe(false);
    });
  });

  describe('computeRepeatingPeriodInfo', () => {
    it('computes base period span and detects degenerate intervals', () => {
      const normal = [
        createColorStop({ id: 's1', color: red, position: percentage(10) }),
        createColorStop({ id: 's2', color: blue, position: percentage(35) }),
      ];
      expect(computeRepeatingPeriodInfo(normal)).toEqual({
        startPercent: 10,
        endPercent: 35,
        spanPercent: 25,
        isDegenerate: false,
      });

      const degenerate = [
        createColorStop({ id: 's1', color: red, position: percentage(50) }),
        createColorStop({ id: 's2', color: blue, position: percentage(50) }),
      ];
      expect(computeRepeatingPeriodInfo(degenerate)).toEqual({
        startPercent: 50,
        endPercent: 50,
        spanPercent: 0,
        isDegenerate: true,
      });
    });
  });
});
