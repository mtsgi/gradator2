import {
  createColorStop,
  createLinearGradient,
  hsl,
  percentage,
  srgb,
  validateGradient,
} from '@gradator/core';
import { describe, expect, it } from 'vitest';
import {
  colorToHex,
  colorToHsl,
  colorToHsv,
  colorToSrgb,
  convertColorSpace,
  derivePickerHsv,
  formatColorCss,
  hsvToColor,
  isSameColorValue,
  normalizeHue,
  parseHexColor,
  withColorAlpha,
  withHslChannel,
  withSrgbChannel,
} from './color-adapter.ts';

describe('color-adapter', () => {
  it('preserves exact precision for values already in [0, 360) and handles boundaries cleanly', () => {
    // Exact zero and -0 -> +0
    expect(Object.is(normalizeHue(0), 0)).toBe(true);
    expect(Object.is(normalizeHue(-0), 0)).toBe(true);

    // Values already inside (0, 360) must be returned verbatim with zero arithmetic drift
    expect(normalizeHue(1e-20)).toBe(1e-20);
    expect(normalizeHue(Number.MIN_VALUE)).toBe(Number.MIN_VALUE);
    expect(normalizeHue(0.1)).toBe(0.1);
    const justBelow360 = 360 - 1e-12;
    expect(normalizeHue(justBelow360)).toBe(justBelow360);
    const maxRepresentableBelow360 = 359.99999999999994;
    expect(normalizeHue(maxRepresentableBelow360)).toBe(maxRepresentableBelow360);

    // Positive remainders above 360 wrap without adding 360
    const over360 = 360 + 1e-12;
    expect(normalizeHue(over360)).toBe(over360 % 360);
    const over720 = 720 + 1e-10;
    expect(normalizeHue(over720)).toBe(over720 % 360);

    // Exact period multiples -> +0
    expect(Object.is(normalizeHue(360), 0)).toBe(true);
    expect(Object.is(normalizeHue(-360), 0)).toBe(true);
    expect(Object.is(normalizeHue(720), 0)).toBe(true);
    expect(Object.is(normalizeHue(-720), 0)).toBe(true);

    // Tiny negative values that round up to 360 map to +0; representable negatives stay strictly < 360
    expect(Object.is(normalizeHue(-1e-20), 0)).toBe(true);
    expect(Object.is(normalizeHue(-Number.MIN_VALUE), 0)).toBe(true);
    const wrappedSmallNeg = normalizeHue(-1e-12);
    expect(wrappedSmallNeg).toBeGreaterThan(0);
    expect(wrappedSmallNeg).toBeLessThan(360);
    expect(normalizeHue(-30)).toBe(330);

    // Non-finite values -> +0
    expect(Object.is(normalizeHue(Number.NaN), 0)).toBe(true);
    expect(Object.is(normalizeHue(Number.POSITIVE_INFINITY), 0)).toBe(true);
    expect(Object.is(normalizeHue(Number.NEGATIVE_INFINITY), 0)).toBe(true);
  });

  it('preserves floating-point RGB precision instead of rounding to integers', () => {
    const converted = hsvToColor({ h: 210, s: 50, v: 50, alpha: 0.75 }, 'srgb');
    if (converted.space !== 'srgb') {
      throw new Error(`Expected srgb color, received ${converted.space}`);
    }
    // r = 63.75, g = 95.625, b = 127.5
    expect(converted.r).toBeCloseTo(63.75, 10);
    expect(converted.g).toBeCloseTo(95.625, 10);
    expect(converted.b).toBeCloseTo(127.5, 10);
    expect(converted.alpha).toBe(0.75);

    const fromHsl = colorToSrgb(hsl(120, 50, 25, 0.5));
    expect(fromHsl.r).toBeCloseTo(31.875, 10);
    expect(fromHsl.g).toBeCloseTo(95.625, 10);
    expect(fromHsl.b).toBeCloseTo(31.875, 10);
  });

  it('preserves target color space when converting HSV back to @gradator/core Color', () => {
    const asSrgb = hsvToColor({ h: 198, s: 77, v: 97, alpha: 0.8 }, 'srgb');
    const asHsl = hsvToColor({ h: 198, s: 77, v: 97, alpha: 0.8 }, 'hsl');

    expect(asSrgb.space).toBe('srgb');
    expect(asHsl.space).toBe('hsl');
    expect(asSrgb.alpha).toBe(0.8);
    expect(asHsl.alpha).toBe(0.8);
  });

  it('updates alpha without color space conversion or channel mutation', () => {
    const originalSrgb = srgb(12.345, 67.89, 200.125, 1);
    const updatedSrgb = withColorAlpha(originalSrgb, 0.42);

    expect(updatedSrgb).toEqual({
      space: 'srgb',
      r: 12.345,
      g: 67.89,
      b: 200.125,
      alpha: 0.42,
    });
    expect(withColorAlpha(originalSrgb, 1)).toBe(originalSrgb);

    const originalHsl = hsl(245.5, 0, 100, 0.9);
    const updatedHsl = withColorAlpha(originalHsl, 0.25);
    expect(updatedHsl).toEqual({
      space: 'hsl',
      h: 245.5,
      s: 0,
      l: 100,
      alpha: 0.25,
    });
    expect(withColorAlpha(originalHsl, 0.9)).toBe(originalHsl);
  });

  it('respects explicit Hue on achromatic HSL models even when s=0 or l=0/100', () => {
    const grayHsl = hsl(215, 0, 50, 1);
    expect(colorToHsl(grayHsl, 45).h).toBe(215);
    expect(colorToHsv(grayHsl, { hue: 45, saturation: 80 }).h).toBe(215);

    const whiteHsl = hsl(310, 60, 100, 1);
    expect(colorToHsv(whiteHsl, { hue: 10 }).h).toBe(310);

    const blackHsl = hsl(145, 70, 0, 1);
    const blackHsv = colorToHsv(blackHsl, { hue: 10, saturation: 65 });
    expect(blackHsv.h).toBe(145);
    expect(blackHsv.s).toBe(65);
    expect(blackHsv.v).toBe(0);
  });

  it('preserves session Hue for achromatic sRGB and session Saturation at black (v=0)', () => {
    const activeSession = { h: 200, s: 72, v: 50, alpha: 1 };

    const achromaticWhite = derivePickerHsv(srgb(255, 255, 255, 1), activeSession);
    expect(achromaticWhite.h).toBe(200);
    expect(achromaticWhite.s).toBe(0);
    expect(achromaticWhite.v).toBe(100);

    const achromaticBlack = derivePickerHsv(srgb(0, 0, 0, 1), activeSession);
    expect(achromaticBlack.h).toBe(200);
    expect(achromaticBlack.s).toBe(72);
    expect(achromaticBlack.v).toBe(0);
  });

  it('resets sRGB session fallbacks on external sync/stop switch while keeping explicit HSL hue', () => {
    const activeSession = { h: 200, s: 72, v: 50, alpha: 1 };

    const switchedToSrgbBlack = derivePickerHsv(srgb(0, 0, 0, 1), activeSession, {
      resetSession: true,
    });
    expect(switchedToSrgbBlack).toEqual({ h: 0, s: 0, v: 0, alpha: 1 });

    const switchedToAchromaticHsl = derivePickerHsv(hsl(280, 0, 0, 1), activeSession, {
      resetSession: true,
    });
    expect(switchedToAchromaticHsl).toEqual({ h: 280, s: 0, v: 0, alpha: 1 });
  });

  it('handles HEX formatting (rounding isolated to HEX) and parsing cleanly', () => {
    const fractional = srgb(56.4, 188.6, 247.5, 0.5);
    expect(colorToHex(fractional)).toBe('#38bdf8');
    expect(colorToHex(fractional, { includeAlpha: true })).toBe('#38bdf880');
    expect(colorToHex(fractional, { includeAlpha: 'auto' })).toBe('#38bdf880');

    // 6-digit hex preserves fallbackAlpha and targetSpace
    const parsedSrgb = parseHexColor('#ff6600', 'srgb', 0.35);
    expect(parsedSrgb).toEqual(srgb(255, 102, 0, 0.35));

    // 3-digit hex without leading #
    const parsedShort = parseHexColor('0f8', 'srgb', 0.6);
    expect(parsedShort).toEqual(srgb(0, 255, 136, 0.6));

    // 8-digit hex overrides alpha
    const parsedAlpha = parseHexColor('#0000ff80', 'srgb', 1);
    if (parsedAlpha?.space !== 'srgb') {
      throw new Error(`Expected srgb color, received ${parsedAlpha?.space ?? 'null'}`);
    }
    expect(parsedAlpha.b).toBe(255);
    expect(parsedAlpha.alpha).toBeCloseTo(128 / 255, 10);

    // Target space HSL preserved
    const parsedHsl = parseHexColor('#ff0000', 'hsl', 0.5);
    expect(parsedHsl).toEqual(hsl(0, 100, 50, 0.5));

    // Invalid hex rejected
    expect(parseHexColor('not-a-color', 'srgb')).toBeNull();
    expect(parseHexColor('#12345', 'srgb')).toBeNull();
  });

  it('updates individual sRGB/HSL channels directly and handles space switching', () => {
    const baseRgb = srgb(10.5, 20.25, 30.75, 0.8);
    expect(withSrgbChannel(baseRgb, 'g', 100.5)).toEqual(srgb(10.5, 100.5, 30.75, 0.8));
    expect(withSrgbChannel(baseRgb, 'r', 10.5)).toBe(baseRgb);

    const baseHsl = hsl(180, 50, 50, 0.8);
    expect(withHslChannel(baseHsl, 'h', 360)).toEqual(hsl(0, 50, 50, 0.8));
    expect(withHslChannel(baseHsl, 'l', 50)).toBe(baseHsl);

    expect(convertColorSpace(baseRgb, 'srgb')).toBe(baseRgb);
    const converted = convertColorSpace(srgb(255, 0, 0, 0.5), 'hsl');
    expect(converted).toEqual(hsl(0, 100, 50, 0.5));
    expect(isSameColorValue(converted, hsl(0, 100, 50, 0.5))).toBe(true);
    expect(formatColorCss(srgb(56, 189, 248, 0.5))).toBe('rgb(56 189 248 / 0.5)');
  });

  it('produces valid color values without color-channel validation issues in @gradator/core', () => {
    const editedSrgb = hsvToColor({ h: 360, s: 120, v: 90, alpha: 1.5 }, 'srgb');
    const editedHsl = hsvToColor({ h: 360, s: 80, v: 60, alpha: -0.2 }, 'hsl');

    const gradient = createLinearGradient({
      id: 'color-validation-check',
      stops: [
        createColorStop({ id: 'start', color: editedSrgb, position: percentage(0) }),
        createColorStop({ id: 'end', color: editedHsl, position: percentage(100) }),
      ],
    });

    const validation = validateGradient(gradient);
    const colorIssues = validation.issues.filter((issue) => issue.path.includes('.color'));
    expect(validation.valid).toBe(true);
    expect(colorIssues).toEqual([]);
  });
});
