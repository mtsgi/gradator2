import {
  hsl,
  srgb,
  type Color,
  type ColorSpace,
  type HslColor,
  type SrgbColor,
} from '@gradator/core';

export interface HsvColor {
  /** Hue in degrees, normalized to [0, 360) */
  readonly h: number;
  /** Saturation percentage (0..100) */
  readonly s: number;
  /** Value / brightness percentage (0..100) */
  readonly v: number;
  /** Alpha channel (0..1) */
  readonly alpha: number;
}

export interface HsvFallbackChannels {
  readonly hue?: number;
  readonly saturation?: number;
}

export interface ColorToHexOptions {
  readonly includeAlpha?: boolean | 'auto';
}

export type SrgbEditableChannel = 'r' | 'g' | 'b';
export type HslEditableChannel = 'h' | 's' | 'l';

export function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

export function clampChannel(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  const clamped = Math.min(max, Math.max(min, value));
  return normalizeZero(clamped);
}

/**
 * Wraps a hue angle in degrees into the half-open interval `[0, 360)` expected
 * by `@gradator/core` validation, preserving exact floating-point precision
 * for values already within `[0, 360)` and positive remainders (matching
 * `@gradator/core`'s `wrapPeriodic`).
 */
export function normalizeHue(hue: number): number {
  if (!Number.isFinite(hue)) {
    return 0;
  }
  if (hue === 0) {
    return 0;
  }
  if (hue > 0 && hue < 360) {
    return hue;
  }
  const remainder = hue % 360;
  if (remainder === 0) {
    return 0;
  }
  if (remainder > 0) {
    return remainder >= 360 ? 0 : remainder;
  }
  const wrapped = remainder + 360;
  return wrapped >= 360 || wrapped === 0 ? 0 : wrapped;
}

function srgbChannelsToHslChannels(
  r: number,
  g: number,
  b: number,
  fallbackHue: number,
): { readonly h: number; readonly s: number; readonly l: number } {
  const rn = clampChannel(r, 0, 255) / 255;
  const gn = clampChannel(g, 0, 255) / 255;
  const bn = clampChannel(b, 0, 255) / 255;

  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;

  if (delta === 0) {
    return {
      h: normalizeHue(fallbackHue),
      s: 0,
      l: clampChannel(l * 100, 0, 100),
    };
  }

  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);

  let hSegment: number;
  if (max === rn) {
    hSegment = (gn - bn) / delta + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    hSegment = (bn - rn) / delta + 2;
  } else {
    hSegment = (rn - gn) / delta + 4;
  }

  return {
    h: normalizeHue(hSegment * 60),
    s: clampChannel(s * 100, 0, 100),
    l: clampChannel(l * 100, 0, 100),
  };
}

function hslChannelsToSrgbChannels(
  h: number,
  s: number,
  l: number,
): { readonly r: number; readonly g: number; readonly b: number } {
  const hn = normalizeHue(h) / 360;
  const sn = clampChannel(s, 0, 100) / 100;
  const ln = clampChannel(l, 0, 100) / 100;

  if (sn === 0) {
    const channel = clampChannel(ln * 255, 0, 255);
    return { r: channel, g: channel, b: channel };
  }

  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;

  const hueToChannel = (tInput: number): number => {
    let t = tInput;
    if (t < 0) {
      t += 1;
    } else if (t > 1) {
      t -= 1;
    }
    if (t < 1 / 6) {
      return p + (q - p) * 6 * t;
    }
    if (t < 1 / 2) {
      return q;
    }
    if (t < 2 / 3) {
      return p + (q - p) * (2 / 3 - t) * 6;
    }
    return p;
  };

  return {
    r: clampChannel(hueToChannel(hn + 1 / 3) * 255, 0, 255),
    g: clampChannel(hueToChannel(hn) * 255, 0, 255),
    b: clampChannel(hueToChannel(hn - 1 / 3) * 255, 0, 255),
  };
}

function hsvChannelsToSrgbChannels(
  h: number,
  s: number,
  v: number,
): { readonly r: number; readonly g: number; readonly b: number } {
  const hn = normalizeHue(h);
  const sn = clampChannel(s, 0, 100) / 100;
  const vn = clampChannel(v, 0, 100) / 100;

  const c = vn * sn;
  const sector = hn / 60;
  const x = c * (1 - Math.abs((sector % 2) - 1));
  const m = vn - c;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (sector < 1) {
    r1 = c;
    g1 = x;
  } else if (sector < 2) {
    r1 = x;
    g1 = c;
  } else if (sector < 3) {
    g1 = c;
    b1 = x;
  } else if (sector < 4) {
    g1 = x;
    b1 = c;
  } else if (sector < 5) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return {
    r: clampChannel((r1 + m) * 255, 0, 255),
    g: clampChannel((g1 + m) * 255, 0, 255),
    b: clampChannel((b1 + m) * 255, 0, 255),
  };
}

function hsvChannelsToHslChannels(
  h: number,
  s: number,
  v: number,
): { readonly h: number; readonly s: number; readonly l: number } {
  const hn = normalizeHue(h);
  const sn = clampChannel(s, 0, 100) / 100;
  const vn = clampChannel(v, 0, 100) / 100;

  const l = vn * (1 - sn / 2);
  const denominator = Math.min(l, 1 - l);
  const sHsl = denominator === 0 ? 0 : (vn - l) / denominator;

  return {
    h: hn,
    s: clampChannel(sHsl * 100, 0, 100),
    l: clampChannel(l * 100, 0, 100),
  };
}

/**
 * Converts a `@gradator/core` Color to sRGB without integer-rounding channels.
 */
export function colorToSrgb(color: Color): SrgbColor {
  if (color.space === 'srgb') {
    const r = clampChannel(color.r, 0, 255);
    const g = clampChannel(color.g, 0, 255);
    const b = clampChannel(color.b, 0, 255);
    const alpha = clampChannel(color.alpha, 0, 1);
    if (
      Object.is(r, color.r) &&
      Object.is(g, color.g) &&
      Object.is(b, color.b) &&
      Object.is(alpha, color.alpha)
    ) {
      return color;
    }
    return srgb(r, g, b, alpha);
  }

  const { r, g, b } = hslChannelsToSrgbChannels(color.h, color.s, color.l);
  return srgb(r, g, b, clampChannel(color.alpha, 0, 1));
}

/**
 * Converts a `@gradator/core` Color to HSL without integer-rounding channels.
 * When the input is already HSL, its explicit `h` is preserved even for
 * achromatic colors (`s === 0` or `l === 0` / `100`).
 */
export function colorToHsl(color: Color, fallbackHue = 0): HslColor {
  if (color.space === 'hsl') {
    const h = normalizeHue(color.h);
    const s = clampChannel(color.s, 0, 100);
    const l = clampChannel(color.l, 0, 100);
    const alpha = clampChannel(color.alpha, 0, 1);
    if (
      Object.is(h, color.h) &&
      Object.is(s, color.s) &&
      Object.is(l, color.l) &&
      Object.is(alpha, color.alpha)
    ) {
      return color;
    }
    return hsl(h, s, l, alpha);
  }

  const { h, s, l } = srgbChannelsToHslChannels(color.r, color.g, color.b, fallbackHue);
  return hsl(h, s, l, clampChannel(color.alpha, 0, 1));
}

/**
 * Converts a `@gradator/core` Color to HSV for the 2D HSV picker area.
 * - For `hsl`, the model's explicit hue is always respected (including achromatic colors).
 * - For achromatic `srgb`, `fallbacks.hue` is preserved.
 * - For pure black (`v === 0`), `fallbacks.saturation` is preserved.
 */
export function colorToHsv(color: Color, fallbacks?: HsvFallbackChannels): HsvColor {
  const fallbackHue = fallbacks?.hue ?? 0;
  const fallbackSaturation = fallbacks?.saturation ?? 0;

  if (color.space === 'hsl') {
    const h = normalizeHue(color.h);
    const sHsl = clampChannel(color.s, 0, 100) / 100;
    const l = clampChannel(color.l, 0, 100) / 100;
    const v = l + sHsl * Math.min(l, 1 - l);
    const sHsv =
      v === 0
        ? clampChannel(fallbackSaturation, 0, 100)
        : clampChannel(2 * (1 - l / v) * 100, 0, 100);

    return {
      h,
      s: sHsv,
      v: clampChannel(v * 100, 0, 100),
      alpha: clampChannel(color.alpha, 0, 1),
    };
  }

  const rn = clampChannel(color.r, 0, 255) / 255;
  const gn = clampChannel(color.g, 0, 255) / 255;
  const bn = clampChannel(color.b, 0, 255) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  let h: number;
  if (delta === 0) {
    h = normalizeHue(fallbackHue);
  } else if (max === rn) {
    h = normalizeHue(((gn - bn) / delta + (gn < bn ? 6 : 0)) * 60);
  } else if (max === gn) {
    h = normalizeHue(((bn - rn) / delta + 2) * 60);
  } else {
    h = normalizeHue(((rn - gn) / delta + 4) * 60);
  }

  const s =
    max === 0
      ? clampChannel(fallbackSaturation, 0, 100)
      : clampChannel((delta / max) * 100, 0, 100);

  return {
    h,
    s,
    v: clampChannel(max * 100, 0, 100),
    alpha: clampChannel(color.alpha, 0, 1),
  };
}

/**
 * Converts an HSV color back into `@gradator/core`'s `Color` while preserving
 * `targetSpace` (`'srgb'` or `'hsl'`) and floating-point channel precision.
 */
export function hsvToColor(hsv: HsvColor, targetSpace: ColorSpace): Color {
  const alpha = clampChannel(hsv.alpha, 0, 1);

  if (targetSpace === 'hsl') {
    const { h, s, l } = hsvChannelsToHslChannels(hsv.h, hsv.s, hsv.v);
    return hsl(h, s, l, alpha);
  }

  const { r, g, b } = hsvChannelsToSrgbChannels(hsv.h, hsv.s, hsv.v);
  return srgb(r, g, b, alpha);
}

/**
 * Synchronizes an HSV editing session from a `@gradator/core` Color.
 * - When `resetSession` is true (e.g. switching stops or receiving an external
 *   model change), fallback hue/saturation are cleared (while still honoring
 *   explicit hue on HSL models).
 * - Otherwise, active session hue (for achromatic sRGB) and saturation (at
 *   pure black `v === 0`) are preserved.
 */
export function derivePickerHsv(
  color: Color,
  previousSession: HsvColor | null,
  options?: { readonly resetSession?: boolean },
): HsvColor {
  if (options?.resetSession === true || previousSession === null) {
    return colorToHsv(color);
  }
  return colorToHsv(color, {
    hue: previousSession.h,
    saturation: previousSession.s,
  });
}

/**
 * Updates only the alpha channel without converting across color spaces,
 * preserving the original `Color.space` and all color channels verbatim.
 */
export function withColorAlpha(color: Color, alpha: number): Color {
  const nextAlpha = clampChannel(alpha, 0, 1);
  if (Object.is(nextAlpha, color.alpha)) {
    return color;
  }
  return {
    ...color,
    alpha: nextAlpha,
  };
}

/**
 * Updates a single channel on an `srgb` color without cross-space conversion.
 */
export function withSrgbChannel(
  color: SrgbColor,
  channel: SrgbEditableChannel,
  value: number,
): SrgbColor {
  const clamped = clampChannel(value, 0, 255);
  if (Object.is(clamped, color[channel])) {
    return color;
  }
  return {
    ...color,
    [channel]: clamped,
  };
}

/**
 * Updates a single channel on an `hsl` color without cross-space conversion.
 */
export function withHslChannel(
  color: HslColor,
  channel: HslEditableChannel,
  value: number,
): HslColor {
  const normalized = channel === 'h' ? normalizeHue(value) : clampChannel(value, 0, 100);
  if (Object.is(normalized, color[channel])) {
    return color;
  }
  return {
    ...color,
    [channel]: normalized,
  };
}

/**
 * Explicitly switches between `srgb` and `hsl` spaces.
 */
export function convertColorSpace(color: Color, targetSpace: ColorSpace, fallbackHue = 0): Color {
  if (color.space === targetSpace) {
    return color;
  }
  if (targetSpace === 'srgb') {
    return colorToSrgb(color);
  }
  return colorToHsl(color, fallbackHue);
}

function byteToHex(value: number): string {
  const rounded = Math.min(255, Math.max(0, Math.round(value)));
  return rounded.toString(16).padStart(2, '0');
}

/**
 * Formats a Color as a hexadecimal string. Integer rounding is isolated to
 * this display/export boundary.
 */
export function colorToHex(color: Color, options?: ColorToHexOptions): string {
  const rgb = colorToSrgb(color);
  const base = `#${byteToHex(rgb.r)}${byteToHex(rgb.g)}${byteToHex(rgb.b)}`;
  const includeAlpha = options?.includeAlpha ?? false;

  if (includeAlpha === true || (includeAlpha === 'auto' && rgb.alpha < 1)) {
    return `${base}${byteToHex(rgb.alpha * 255)}`;
  }

  return base;
}

const HEX_PATTERN = /^#?(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * Parses `#RGB`, `#RGBA`, `#RRGGBB`, or `#RRGGBBAA` (leading `#` optional)
 * into the requested `targetSpace`. For 3/6-digit hex, `fallbackAlpha` is kept.
 */
export function parseHexColor(
  input: string,
  targetSpace: ColorSpace,
  fallbackAlpha = 1,
  fallbackHue = 0,
): Color | null {
  const trimmed = input.trim();
  if (!HEX_PATTERN.test(trimmed)) {
    return null;
  }

  const raw = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  let r: number;
  let g: number;
  let b: number;
  let alpha = clampChannel(fallbackAlpha, 0, 1);

  if (raw.length === 3 || raw.length === 4) {
    r = Number.parseInt(raw[0] + raw[0], 16);
    g = Number.parseInt(raw[1] + raw[1], 16);
    b = Number.parseInt(raw[2] + raw[2], 16);
    if (raw.length === 4) {
      alpha = clampChannel(Number.parseInt(raw[3] + raw[3], 16) / 255, 0, 1);
    }
  } else {
    r = Number.parseInt(raw.slice(0, 2), 16);
    g = Number.parseInt(raw.slice(2, 4), 16);
    b = Number.parseInt(raw.slice(4, 6), 16);
    if (raw.length === 8) {
      alpha = clampChannel(Number.parseInt(raw.slice(6, 8), 16) / 255, 0, 1);
    }
  }

  const parsedSrgb = srgb(r, g, b, alpha);
  return targetSpace === 'srgb' ? parsedSrgb : colorToHsl(parsedSrgb, fallbackHue);
}

/**
 * Exact structural comparison for two `@gradator/core` colors.
 */
export function isSameColorValue(a: Color, b: Color): boolean {
  if (a === b) {
    return true;
  }
  if (a.space !== b.space) {
    return false;
  }
  if (a.space === 'srgb' && b.space === 'srgb') {
    return (
      Object.is(a.r, b.r) &&
      Object.is(a.g, b.g) &&
      Object.is(a.b, b.b) &&
      Object.is(a.alpha, b.alpha)
    );
  }
  if (a.space === 'hsl' && b.space === 'hsl') {
    return (
      Object.is(a.h, b.h) &&
      Object.is(a.s, b.s) &&
      Object.is(a.l, b.l) &&
      Object.is(a.alpha, b.alpha)
    );
  }
  return false;
}

function formatNumberForCss(value: number): string {
  const safe = normalizeZero(value);
  return String(Number(safe.toFixed(6)));
}

/**
 * Formats a CSS Color 4 preview string for UI elements (swatches, alpha tracks)
 * without mutating the underlying model.
 */
export function formatColorCss(color: Color): string {
  if (color.space === 'srgb') {
    const c = colorToSrgb(color);
    if (c.alpha < 1) {
      return `rgb(${formatNumberForCss(c.r)} ${formatNumberForCss(c.g)} ${formatNumberForCss(c.b)} / ${formatNumberForCss(c.alpha)})`;
    }
    return `rgb(${formatNumberForCss(c.r)} ${formatNumberForCss(c.g)} ${formatNumberForCss(c.b)})`;
  }

  const c = colorToHsl(color);
  if (c.alpha < 1) {
    return `hsl(${formatNumberForCss(c.h)} ${formatNumberForCss(c.s)}% ${formatNumberForCss(c.l)}% / ${formatNumberForCss(c.alpha)})`;
  }
  return `hsl(${formatNumberForCss(c.h)} ${formatNumberForCss(c.s)}% ${formatNumberForCss(c.l)}%)`;
}
