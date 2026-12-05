import {
  isAnglePercentage,
  isColorStop,
  percentage,
  srgb,
  type AnglePercentage,
  type Color,
  type ColorStop,
  type GradientKind,
  type GradientStop,
  type StopPosition,
} from '@gradator/core';
import { clampChannel, normalizeZero } from './color-adapter.ts';
import { compareConicPositions, conicPositionToPercent } from './conic-geometry.ts';

export interface StopAdditionPlan {
  readonly percent: number;
  readonly index: number;
  readonly color: Color;
}

export interface RepeatingPeriodInfo {
  readonly startPercent: number;
  readonly endPercent: number;
  readonly spanPercent: number;
  readonly isDegenerate: boolean;
}

export function getStopPercent(stop: GradientStop): number | null {
  if (stop.position?.unit === '%' && Number.isFinite(stop.position.value)) {
    return stop.position.value;
  }
  return null;
}

/**
 * Resolves a stop's relative percentage (`0..100` for normal range, unclamped
 * for out-of-range values):
 * - `linear` / `radial`: only `%` stops are comparable (`<length>` returns `null`).
 * - `conic`: all `<angle-percentage>` units (`% / deg / rad / grad / turn`) are comparable.
 */
export function getStopRelativePercent(
  stop: GradientStop,
  kind: GradientKind = 'linear',
): number | null {
  if (kind !== 'conic') {
    return getStopPercent(stop);
  }
  if (stop.position !== undefined && isAnglePercentage(stop.position)) {
    return conicPositionToPercent(stop.position);
  }
  return null;
}

function isComparablePercentColorStop(stop: GradientStop): stop is ColorStop & {
  readonly position: { readonly unit: '%'; readonly value: number };
} {
  return isColorStop(stop) && getStopPercent(stop) !== null;
}

function isComparableConicColorStop(stop: GradientStop): stop is ColorStop<AnglePercentage> & {
  readonly position: AnglePercentage;
} {
  return (
    isColorStop(stop) &&
    stop.position !== undefined &&
    isAnglePercentage(stop.position) &&
    conicPositionToPercent(stop.position) !== null
  );
}

/**
 * Computes the destination array index when updating a comparable `ColorStop`
 * position (`%` for Linear/Radial, any `<angle-percentage>` for Conic).
 *
 * Rules:
 * - Moves only past comparable `ColorStop` neighbors strictly crossed
 *   (`neighbor < next` forward, `neighbor > next` backward).
 * - Equal-position stops (hard stops, including cross-unit conic ties like
 *   `90deg` and `25%`) never reorder spontaneously.
 * - Never crosses `ColorHint`, omitted-position stops, or non-comparable stops
 *   so CSS Parser models remain structurally intact.
 */
export function computeReorderedStopIndex(
  stops: readonly GradientStop[],
  stopId: string,
  nextPercent: number,
  kind: GradientKind = 'linear',
  nextPosition?: StopPosition,
): number {
  const fromIndex = stops.findIndex((stop) => stop.id === stopId);
  if (fromIndex === -1 || !Number.isFinite(nextPercent)) {
    return fromIndex;
  }

  const target = stops[fromIndex];
  if (!isColorStop(target)) {
    return fromIndex;
  }

  let toIndex = fromIndex;

  if (kind === 'conic') {
    const targetConicPos: AnglePercentage =
      nextPosition !== undefined && isAnglePercentage(nextPosition)
        ? nextPosition
        : percentage(nextPercent);

    // Step forward past neighbors strictly smaller than `targetConicPos`
    while (toIndex + 1 < stops.length) {
      const next = stops[toIndex + 1];
      if (!isComparableConicColorStop(next)) {
        break;
      }
      const cmp = compareConicPositions(next.position, targetConicPos);
      if (cmp !== -1) {
        break;
      }
      toIndex += 1;
    }

    if (toIndex !== fromIndex) {
      return toIndex;
    }

    // Step backward before neighbors strictly greater than `targetConicPos`
    while (toIndex - 1 >= 0) {
      const prev = stops[toIndex - 1];
      if (!isComparableConicColorStop(prev)) {
        break;
      }
      const cmp = compareConicPositions(prev.position, targetConicPos);
      if (cmp !== 1) {
        break;
      }
      toIndex -= 1;
    }

    return toIndex;
  }

  // Step forward past neighbors strictly smaller than `nextPercent`
  while (toIndex + 1 < stops.length) {
    const next = stops[toIndex + 1];
    if (!isComparablePercentColorStop(next) || next.position.value >= nextPercent) {
      break;
    }
    toIndex += 1;
  }

  if (toIndex !== fromIndex) {
    return toIndex;
  }

  // Step backward before neighbors strictly greater than `nextPercent`
  while (toIndex - 1 >= 0) {
    const prev = stops[toIndex - 1];
    if (!isComparablePercentColorStop(prev) || prev.position.value <= nextPercent) {
      break;
    }
    toIndex -= 1;
  }

  return toIndex;
}

function findInsertionIndexForPercent(
  stops: readonly GradientStop[],
  percent: number,
  kind: GradientKind = 'linear',
): number {
  let insertIndex = stops.length;
  for (let i = 0; i < stops.length; i += 1) {
    const stop = stops[i];
    if (!isColorStop(stop)) {
      continue;
    }
    const stopPct = getStopRelativePercent(stop, kind);
    if (stopPct !== null && stopPct > percent) {
      insertIndex = i;
      break;
    }
  }
  return insertIndex;
}

/**
 * Plans adding a new stop when the user clicks/taps empty space on the Canvas
 * direction line / ring or horizontal Stop track at `percent`.
 *
 * Initial color policy (agreed in grill-me): copies the nearest preceding
 * comparable stop's color (or the first stop's color before the start, or the
 * selected stop as fallback) verbatim — preserving `Color.space`, channel
 * precision, and alpha without inventing a custom interpolation engine.
 */
export function planStopAdditionAtPercent(
  stops: readonly GradientStop[],
  percent: number,
  selectedStopId: string | null,
  kind: GradientKind = 'linear',
): StopAdditionPlan {
  const safePercent = clampChannel(normalizeZero(percent), 0, 100);
  const insertIndex = findInsertionIndexForPercent(stops, safePercent, kind);

  let anchorColor: Color | null = null;
  for (let i = insertIndex - 1; i >= 0; i -= 1) {
    const stop = stops[i];
    if (isColorStop(stop)) {
      anchorColor = stop.color;
      break;
    }
  }

  if (anchorColor === null) {
    for (let i = insertIndex; i < stops.length; i += 1) {
      const stop = stops[i];
      if (isColorStop(stop)) {
        anchorColor = stop.color;
        break;
      }
    }
  }

  if (anchorColor === null && selectedStopId !== null) {
    const selected = stops.find((stop) => stop.id === selectedStopId && isColorStop(stop));
    if (selected && isColorStop(selected)) {
      anchorColor = selected.color;
    }
  }

  return {
    percent: safePercent,
    index: insertIndex,
    color: anchorColor ?? srgb(129, 140, 248, 1),
  };
}

/**
 * Plans adding a new stop from the `+ 追加` button near the currently selected
 * stop. Copies the selected stop's color verbatim and chooses the midpoint
 * between the selected stop and its next neighbor (or previous neighbor when
 * the selected stop is last). New stops are always created in `%`.
 */
export function planStopAdditionNearSelected(
  stops: readonly GradientStop[],
  selectedStopId: string | null,
  kind: GradientKind = 'linear',
): StopAdditionPlan {
  const colorStops = stops.filter(isColorStop);
  if (colorStops.length === 0) {
    return {
      percent: 50,
      index: stops.length,
      color: srgb(129, 140, 248, 1),
    };
  }

  const selectedColorIndex = Math.max(
    0,
    colorStops.findIndex((stop) => stop.id === selectedStopId),
  );
  const selected = colorStops[selectedColorIndex];
  const selectedPercent = getStopRelativePercent(selected, kind);

  const nextColorStop =
    selectedColorIndex + 1 < colorStops.length ? colorStops[selectedColorIndex + 1] : null;
  const prevColorStop = selectedColorIndex > 0 ? colorStops[selectedColorIndex - 1] : null;

  const nextPercent = nextColorStop ? getStopRelativePercent(nextColorStop, kind) : null;
  const prevPercent = prevColorStop ? getStopRelativePercent(prevColorStop, kind) : null;

  let targetPercent: number;
  if (selectedPercent !== null && nextPercent !== null && nextPercent !== selectedPercent) {
    targetPercent = Math.round((selectedPercent + nextPercent) / 2);
  } else if (selectedPercent !== null && prevPercent !== null && prevPercent !== selectedPercent) {
    targetPercent = Math.round((prevPercent + selectedPercent) / 2);
  } else if (selectedPercent !== null) {
    targetPercent =
      selectedPercent < 100
        ? Math.min(100, selectedPercent + 10)
        : Math.max(0, selectedPercent - 10);
  } else {
    targetPercent = 50;
  }

  const safePercent = clampChannel(normalizeZero(targetPercent), 0, 100);
  const selectedRawIndex = stops.findIndex((stop) => stop.id === selected.id);
  let insertIndex = findInsertionIndexForPercent(stops, safePercent, kind);

  // If inserting at the exact same percent as the selected stop, place immediately after it
  if (selectedPercent !== null && safePercent === selectedPercent && selectedRawIndex !== -1) {
    insertIndex = selectedRawIndex + 1;
  }

  return {
    percent: safePercent,
    index: insertIndex,
    color: selected.color,
  };
}

/**
 * Resolves which `ColorStop` should become selected after removing `removedStopId`:
 * prefers the stop now occupying the same index (next stop), falling back to the
 * preceding stop when removing the last stop.
 */
export function resolveNextSelectedStopIdAfterRemove(
  colorStops: readonly ColorStop[],
  removedStopId: string,
): string | null {
  const index = colorStops.findIndex((stop) => stop.id === removedStopId);
  if (index === -1) {
    return colorStops[0]?.id ?? null;
  }
  const remaining = colorStops.filter((stop) => stop.id !== removedStopId);
  if (remaining.length === 0) {
    return null;
  }
  return remaining[Math.min(index, remaining.length - 1)]?.id ?? null;
}

/**
 * Returns true when `stopId` can swap array order with its immediate `prev` or
 * `next` neighbor because both are `ColorStop`s at the exact same position
 * (hard stop ordering; supports cross-unit equality in Conic such as `90deg` == `25%`).
 */
export function canReorderStopWithNeighbor(
  stops: readonly GradientStop[],
  stopId: string,
  direction: 'prev' | 'next',
  kind: GradientKind = 'linear',
): boolean {
  const index = stops.findIndex((stop) => stop.id === stopId);
  if (index === -1) {
    return false;
  }
  const neighborIndex = direction === 'prev' ? index - 1 : index + 1;
  if (neighborIndex < 0 || neighborIndex >= stops.length) {
    return false;
  }
  const current = stops[index];
  const neighbor = stops[neighborIndex];
  if (kind === 'conic') {
    if (!isComparableConicColorStop(current) || !isComparableConicColorStop(neighbor)) {
      return false;
    }
    return compareConicPositions(current.position, neighbor.position) === 0;
  }
  if (!isComparablePercentColorStop(current) || !isComparablePercentColorStop(neighbor)) {
    return false;
  }
  return Object.is(current.position.value, neighbor.position.value);
}

/**
 * Derives visual repeating base-period bounds from `%`-positioned `ColorStop`s
 * for Canvas and StopTrack guide highlights. Formal degenerate validation is
 * still owned by `@gradator/core`'s `validateGradient()`.
 */
export function computeRepeatingPeriodInfo(
  colorStops: readonly ColorStop[],
): RepeatingPeriodInfo | null {
  if (colorStops.length < 2) {
    return null;
  }
  const first = getStopPercent(colorStops[0]);
  const last = getStopPercent(colorStops[colorStops.length - 1]);
  if (first === null || last === null) {
    return null;
  }

  let runningMax = first;
  for (let i = 1; i < colorStops.length; i += 1) {
    const pos = getStopPercent(colorStops[i]);
    if (pos === null) {
      return null;
    }
    if (pos > runningMax) {
      runningMax = pos;
    }
  }

  const endPercent = Math.max(runningMax, last);
  const spanPercent = normalizeZero(endPercent - first);
  return {
    startPercent: normalizeZero(first),
    endPercent: normalizeZero(endPercent),
    spanPercent,
    isDegenerate: spanPercent <= 0,
  };
}
