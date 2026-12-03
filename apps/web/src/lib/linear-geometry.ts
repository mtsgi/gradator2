import type { LinearDirection } from '@gradator/core';
import { clampChannel, normalizeHue, normalizeZero } from './color-adapter.ts';

export const CANVAS_ASPECT_RATIOS = ['1:1', '4:3', '16:9', '9:16'] as const;

export type CanvasAspectRatio = (typeof CANVAS_ASPECT_RATIOS)[number];

/**
 * Circular hit-target radius for Canvas stop & angle handles.
 * Because `2 * CANVAS_HANDLE_HIT_RADIUS (36px) < CANVAS_ANGLE_HANDLE_OFFSET (40px)`,
 * the 100% stop handle and the outward-offset angle handle never overlap at any
 * angle (including 45/135/225/315deg diagonals).
 */
export const CANVAS_HANDLE_HIT_RADIUS = 18;
export const CANVAS_ANGLE_HANDLE_OFFSET = 40;
/** Stage clearance beyond handle center so the entire hit circle stays inside the stage. */
export const CANVAS_STAGE_EDGE_PADDING = CANVAS_HANDLE_HIT_RADIUS + 2;

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface Rect2D {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface CanvasPreviewRectOptions {
  /** Outward offset (px) from the 100% endpoint to the circular angle handle */
  readonly angleHandleOffset?: number;
  /** Additional clearance (px) beyond the angle handle center to the stage edge */
  readonly edgePadding?: number;
}

export interface LinearGradientLineGeometry {
  readonly angleDegrees: number;
  readonly unitVector: Point2D;
  readonly length: number;
  readonly center: Point2D;
  readonly start: Point2D;
  readonly end: Point2D;
  /** Segment clipped to the preview rectangle (solid line inside box) */
  readonly innerStart: Point2D;
  readonly innerEnd: Point2D;
  /** Offset position of the circular angle handle beyond the 100% endpoint */
  readonly angleHandle: Point2D;
  readonly hasStartOvershoot: boolean;
  readonly hasEndOvershoot: boolean;
}

const ASPECT_RATIO_VALUES: Record<CanvasAspectRatio, number> = {
  '1:1': 1,
  '4:3': 4 / 3,
  '16:9': 16 / 9,
  '9:16': 9 / 16,
};

export function getAspectRatioValue(aspectRatio: CanvasAspectRatio): number {
  return ASPECT_RATIO_VALUES[aspectRatio];
}

/**
 * Computes a centered preview rectangle inside the Canvas stage that maintains
 * the chosen aspect ratio and guarantees the full 360-degree orbit of the CSS
 * linear-gradient endpoints (`S`, `E`), outward-offset angle handle, and their
 * full hit circles fit inside the stage without clipping.
 *
 * Because the result depends only on stage dimensions, aspect ratio, and
 * constant handle clearances (never on guide visibility or current angle),
 * toggling guides ON/OFF or rotating the angle never causes layout shift.
 */
export function computeCanvasPreviewRect(
  stageWidth: number,
  stageHeight: number,
  aspectRatio: CanvasAspectRatio,
  options?: CanvasPreviewRectOptions,
): Rect2D {
  if (
    !Number.isFinite(stageWidth) ||
    !Number.isFinite(stageHeight) ||
    stageWidth <= 0 ||
    stageHeight <= 0
  ) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const ratio = getAspectRatioValue(aspectRatio);
  const angleHandleOffset = Math.max(0, options?.angleHandleOffset ?? CANVAS_ANGLE_HANDLE_OFFSET);
  const edgePadding = Math.max(0, options?.edgePadding ?? CANVAS_STAGE_EDGE_PADDING);
  const clearance = angleHandleOffset + edgePadding;

  const diag = Math.hypot(ratio, 1);
  // Closed-form maximum half-extents of CSS linear-gradient endpoints across all angles:
  // max_theta |Ex - Cx| = H * (r + sqrt(r^2 + 1)) / 4
  // max_theta |Ey - Cy| = H * (1 + sqrt(r^2 + 1)) / 4
  const orbitXFactor = (ratio + diag) / 4;
  const orbitYFactor = (1 + diag) / 4;

  const availHalfW = stageWidth / 2 - clearance;
  const availHalfH = stageHeight / 2 - clearance;

  let height: number;
  if (availHalfW > 0 && availHalfH > 0) {
    height = Math.min(availHalfW / orbitXFactor, availHalfH / orbitYFactor);
  } else {
    // Graceful fallback for extremely small stage dimensions
    const fallbackW = stageWidth * 0.6;
    const fallbackH = stageHeight * 0.6;
    height = Math.min(fallbackW / ratio, fallbackH);
  }

  const width = height * ratio;
  return {
    x: normalizeZero((stageWidth - width) / 2),
    y: normalizeZero((stageHeight - height) / 2),
    width: normalizeZero(width),
    height: normalizeZero(height),
  };
}

/**
 * Resolves a `@gradator/core` `LinearDirection` (including omitted direction,
 * non-deg angle units, and CSS magic `side-or-corner` directions) into CSS
 * degrees in `[0, 360)` for Canvas visualization without mutating the model.
 */
export function resolveLinearAngleDegrees(
  direction: LinearDirection | undefined,
  boxWidth: number,
  boxHeight: number,
): number {
  if (direction === undefined) {
    return 180;
  }

  if (direction.kind === 'angle') {
    const { value, unit } = direction.angle;
    if (!Number.isFinite(value)) {
      return 180;
    }
    switch (unit) {
      case 'deg':
        return normalizeHue(value);
      case 'turn':
        return normalizeHue(value * 360);
      case 'grad':
        return normalizeHue(value * 0.9);
      case 'rad':
        return normalizeHue((value * 180) / Math.PI);
    }
  }

  const hasValidBox =
    Number.isFinite(boxWidth) && Number.isFinite(boxHeight) && boxWidth > 0 && boxHeight > 0;
  const cornerDeg = hasValidBox ? (Math.atan2(boxHeight, boxWidth) * 180) / Math.PI : 45;

  switch (direction.to) {
    case 'top':
      return 0;
    case 'right':
      return 90;
    case 'bottom':
      return 180;
    case 'left':
      return 270;
    case 'top right':
      return normalizeHue(cornerDeg);
    case 'bottom right':
      return normalizeHue(180 - cornerDeg);
    case 'bottom left':
      return normalizeHue(180 + cornerDeg);
    case 'top left':
      return normalizeHue(360 - cornerDeg);
  }
}

function clipSegmentToRect(
  start: Point2D,
  end: Point2D,
  rect: Rect2D,
): { readonly tMin: number; readonly tMax: number } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const minX = rect.x;
  const maxX = rect.x + rect.width;
  const minY = rect.y;
  const maxY = rect.y + rect.height;

  let tMin = 0;
  let tMax = 1;

  const clipAxis = (origin: number, delta: number, boundMin: number, boundMax: number): boolean => {
    if (Math.abs(delta) < 1e-12) {
      return origin >= boundMin - 1e-9 && origin <= boundMax + 1e-9;
    }
    let t1 = (boundMin - origin) / delta;
    let t2 = (boundMax - origin) / delta;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    return tMin <= tMax + 1e-9;
  };

  if (!clipAxis(start.x, dx, minX, maxX) || !clipAxis(start.y, dy, minY, maxY)) {
    return { tMin: 0, tMax: 1 };
  }

  const clampedMin = clampChannel(tMin, 0, 1);
  const clampedMax = clampChannel(tMax, 0, 1);
  return {
    tMin: Math.min(clampedMin, clampedMax),
    tMax: Math.max(clampedMin, clampedMax),
  };
}

/**
 * Computes the CSS Images specification gradient line for `linear-gradient()`:
 * - `u = (sin(theta), -cos(theta))` where `0deg` points up, clockwise
 * - `L = |W * sin(theta)| + |H * cos(theta)|`
 * - `S = C - u * (L / 2)`, `E = C + u * (L / 2)`
 */
export function computeLinearGradientLine(
  boxRect: Rect2D,
  angleDegrees: number,
  angleHandleOffset = CANVAS_ANGLE_HANDLE_OFFSET,
): LinearGradientLineGeometry | null {
  if (
    !Number.isFinite(boxRect.x) ||
    !Number.isFinite(boxRect.y) ||
    !Number.isFinite(boxRect.width) ||
    !Number.isFinite(boxRect.height) ||
    boxRect.width <= 0 ||
    boxRect.height <= 0
  ) {
    return null;
  }

  const normalizedAngle = normalizeHue(angleDegrees);
  const theta = (normalizedAngle * Math.PI) / 180;
  const ux = normalizeZero(Math.sin(theta));
  const uy = normalizeZero(-Math.cos(theta));
  const length = Math.abs(boxRect.width * ux) + Math.abs(boxRect.height * uy);

  if (!Number.isFinite(length) || length <= 0) {
    return null;
  }

  const center: Point2D = {
    x: normalizeZero(boxRect.x + boxRect.width / 2),
    y: normalizeZero(boxRect.y + boxRect.height / 2),
  };
  const halfLength = length / 2;
  const start: Point2D = {
    x: normalizeZero(center.x - ux * halfLength),
    y: normalizeZero(center.y - uy * halfLength),
  };
  const end: Point2D = {
    x: normalizeZero(center.x + ux * halfLength),
    y: normalizeZero(center.y + uy * halfLength),
  };

  const { tMin, tMax } = clipSegmentToRect(start, end, boxRect);
  const innerStart: Point2D = {
    x: normalizeZero(start.x + (end.x - start.x) * tMin),
    y: normalizeZero(start.y + (end.y - start.y) * tMin),
  };
  const innerEnd: Point2D = {
    x: normalizeZero(start.x + (end.x - start.x) * tMax),
    y: normalizeZero(start.y + (end.y - start.y) * tMax),
  };

  const safeOffset = Number.isFinite(angleHandleOffset)
    ? Math.max(0, angleHandleOffset)
    : CANVAS_ANGLE_HANDLE_OFFSET;
  const angleHandle: Point2D = {
    x: normalizeZero(end.x + ux * safeOffset),
    y: normalizeZero(end.y + uy * safeOffset),
  };

  return {
    angleDegrees: normalizedAngle,
    unitVector: { x: ux, y: uy },
    length,
    center,
    start,
    end,
    innerStart,
    innerEnd,
    angleHandle,
    hasStartOvershoot: tMin > 1e-4,
    hasEndOvershoot: tMax < 1 - 1e-4,
  };
}

/**
 * Computes the shortest Euclidean distance from `point` to the finite line
 * segment `[start, end]`. Used to verify direction-line tap release bounds.
 */
export function distancePointToSegment(point: Point2D, start: Point2D, end: Point2D): number {
  if (
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    !Number.isFinite(start.x) ||
    !Number.isFinite(start.y) ||
    !Number.isFinite(end.x) ||
    !Number.isFinite(end.y)
  ) {
    return Number.POSITIVE_INFINITY;
  }

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    return Math.hypot(point.x - start.x, point.y - start.y);
  }
  const t = clampChannel(((point.x - start.x) * dx + (point.y - start.y) * dy) / lenSq, 0, 1);
  const closestX = start.x + t * dx;
  const closestY = start.y + t * dy;
  return Math.hypot(point.x - closestX, point.y - closestY);
}

/**
 * Maps a stop percentage `p` to its exact `(x, y)` coordinate along the CSS
 * gradient line: `S + u * L * (p / 100)`.
 */
export function getStopPointOnLine(line: LinearGradientLineGeometry, percent: number): Point2D {
  const safePercent = Number.isFinite(percent) ? percent : 0;
  const distance = line.length * (safePercent / 100);
  return {
    x: normalizeZero(line.start.x + line.unitVector.x * distance),
    y: normalizeZero(line.start.y + line.unitVector.y * distance),
  };
}

/**
 * Projects a pointer coordinate onto the CSS gradient line and returns its
 * percentage `100 * ((P - S) · u) / L` (unclamped by default, or clamped when
 * `options.clamp` is true).
 */
export function projectPointToLinearPercent(
  line: LinearGradientLineGeometry,
  point: Point2D,
  options?: { readonly clamp?: boolean },
): number {
  if (
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    !Number.isFinite(line.length) ||
    line.length <= 0
  ) {
    return 0;
  }

  const dot =
    (point.x - line.start.x) * line.unitVector.x + (point.y - line.start.y) * line.unitVector.y;
  const rawPercent = normalizeZero((100 * dot) / line.length);
  if (options?.clamp === true) {
    return clampChannel(rawPercent, 0, 100);
  }
  return rawPercent;
}

/**
 * Computes the CSS linear-gradient angle in `[0, 360)` from center `C` to
 * pointer `P` (`0deg` = up, `90deg` = right, clockwise).
 * Returns `fallbackDegrees` when `P` coincides with `C` or contains non-finite values.
 */
export function computeAngleFromCenter(
  center: Point2D,
  point: Point2D,
  fallbackDegrees = 0,
): number {
  if (
    !Number.isFinite(center.x) ||
    !Number.isFinite(center.y) ||
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y)
  ) {
    return normalizeHue(fallbackDegrees);
  }

  const dx = point.x - center.x;
  const dy = point.y - center.y;
  if (Math.hypot(dx, dy) < 1e-9) {
    return normalizeHue(fallbackDegrees);
  }

  const rawDegrees = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return normalizeHue(rawDegrees);
}

/**
 * Snaps an angle in degrees to increments of `step` (e.g. `1` or `15`),
 * wrapping cleanly into `[0, 360)`.
 */
export function snapAngleDegrees(degrees: number, step: number): number {
  if (!Number.isFinite(degrees)) {
    return 0;
  }
  if (!Number.isFinite(step) || step <= 0) {
    return normalizeHue(degrees);
  }
  return normalizeHue(Math.round(degrees / step) * step);
}

/**
 * Snaps a stop percentage to increments of `step` (e.g. `1` or `5`) and clamps
 * into the MVP editable range `[0, 100]`.
 */
export function snapPercent(percent: number, step: number): number {
  if (!Number.isFinite(percent)) {
    return 0;
  }
  if (!Number.isFinite(step) || step <= 0) {
    return clampChannel(percent, 0, 100);
  }
  return clampChannel(Math.round(percent / step) * step, 0, 100);
}
