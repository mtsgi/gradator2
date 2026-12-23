import { hsl, isAngleUnit, srgb, type AngleUnit, type Color } from '@gradator/core';
import { lookupNamedColorRgb, UNSUPPORTED_CSS_COLOR_KEYWORDS } from './parse-named-colors.ts';
import type { GradientParseError, GradientParseWarning, ParseSourceSpan } from './parse-result.ts';
import {
  extractFunctionCall,
  spanOfToken,
  spanOfTokens,
  splitTopLevelByComma,
  type SignificantToken,
} from './parse-tokenizer.ts';

export const UNSUPPORTED_CSS_COLOR_FUNCTIONS: ReadonlySet<string> = new Set<string>([
  'hwb',
  'lab',
  'lch',
  'oklab',
  'oklch',
  'color',
  'color-mix',
  'light-dark',
  'device-cmyk',
  'contrast-color',
]);

export const UNSUPPORTED_CSS_VALUE_FUNCTIONS: ReadonlySet<string> = new Set<string>([
  'var',
  'env',
  'attr',
  'calc',
  'min',
  'max',
  'clamp',
  'round',
  'mod',
  'rem',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'pow',
  'sqrt',
  'hypot',
  'log',
  'exp',
  'abs',
  'sign',
]);

const HEX_DIGITS_PATTERN = /^[0-9a-fA-F]+$/;

export type ParseColorResult =
  | {
      readonly ok: true;
      readonly color: Color;
      readonly nextIndex: number;
      readonly span: ParseSourceSpan;
      readonly warnings: readonly GradientParseWarning[];
    }
  | {
      readonly ok: false;
      readonly error: GradientParseError;
    };

function createError(
  code: GradientParseError['code'],
  message: string,
  span: ParseSourceSpan,
): GradientParseError {
  return {
    severity: 'error',
    code,
    message,
    span,
  };
}

function createClampWarning(
  channelLabel: string,
  rawLabel: string,
  clampedValue: number,
  span: ParseSourceSpan,
): GradientParseWarning {
  return {
    severity: 'warning',
    code: 'COLOR_CHANNEL_CLAMPED',
    message: `Color channel ${channelLabel} (${rawLabel}) was clamped to ${clampedValue} per CSS Color 4.`,
    span,
  };
}

function wrapPeriodicPositive(value: number, period: number): number {
  if (value === 0) {
    return 0;
  }
  if (value > 0 && value < period) {
    return value;
  }
  const remainder = value % period;
  if (remainder === 0) {
    return 0;
  }
  if (remainder > 0) {
    return remainder >= period ? 0 : remainder;
  }
  const wrapped = remainder + period;
  return wrapped >= period || wrapped === 0 ? 0 : wrapped;
}

export function convertCssHueToDegrees(value: number, unit: AngleUnit): number {
  switch (unit) {
    case 'deg':
      return wrapPeriodicPositive(value, 360);
    case 'grad': {
      const wrapped = wrapPeriodicPositive(value, 400);
      const deg = (wrapped * 9) / 10;
      return deg >= 360 || deg === 0 ? 0 : deg;
    }
    case 'turn': {
      const wrapped = wrapPeriodicPositive(value, 1);
      const deg = wrapped * 360;
      return deg >= 360 || deg === 0 ? 0 : deg;
    }
    case 'rad': {
      const wrapped = wrapPeriodicPositive(value, 2 * Math.PI);
      const deg = (wrapped * 180) / Math.PI;
      return deg >= 360 || deg === 0 ? 0 : deg;
    }
  }
}

function findUnsupportedInsideColorArgs(
  args: readonly SignificantToken[],
): GradientParseError | null {
  if (args.length > 0 && args[0].kind === 'ident' && args[0].lowerValue === 'from') {
    return createError(
      'UNSUPPORTED_SYNTAX',
      'CSS relative color syntax ("from ...") is not supported.',
      spanOfToken(args[0]),
    );
  }

  for (const token of args) {
    if (token.kind === 'ident' && token.lowerValue === 'none') {
      return createError(
        'UNSUPPORTED_SYNTAX',
        'CSS Color 4 missing component keyword "none" is not supported.',
        spanOfToken(token),
      );
    }
    if (token.kind === 'function') {
      if (UNSUPPORTED_CSS_VALUE_FUNCTIONS.has(token.lowerName)) {
        return createError(
          'UNSUPPORTED_SYNTAX',
          `CSS function "${token.name}()" inside color notation is not supported.`,
          spanOfToken(token),
        );
      }
      if (UNSUPPORTED_CSS_COLOR_FUNCTIONS.has(token.lowerName)) {
        return createError(
          'UNSUPPORTED_SYNTAX',
          `CSS color function "${token.name}()" is not supported.`,
          spanOfToken(token),
        );
      }
    }
  }

  return null;
}

function parseAlphaToken(
  token: SignificantToken,
  warnings: GradientParseWarning[],
):
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly error: GradientParseError } {
  const span = spanOfToken(token);
  if (token.kind === 'number') {
    if (token.value < 0) {
      warnings.push(createClampWarning('alpha', token.raw, 0, span));
      return { ok: true, value: 0 };
    }
    if (token.value > 1) {
      warnings.push(createClampWarning('alpha', token.raw, 1, span));
      return { ok: true, value: 1 };
    }
    return { ok: true, value: token.value === 0 ? 0 : token.value };
  }
  if (token.kind === 'percentage') {
    if (token.value < 0) {
      warnings.push(createClampWarning('alpha', `${token.raw}%`, 0, span));
      return { ok: true, value: 0 };
    }
    if (token.value > 100) {
      warnings.push(createClampWarning('alpha', `${token.raw}%`, 1, span));
      return { ok: true, value: 1 };
    }
    if (token.value === 0) {
      return { ok: true, value: 0 };
    }
    if (token.value === 100) {
      return { ok: true, value: 1 };
    }
    return { ok: true, value: token.value / 100 };
  }
  return {
    ok: false,
    error: createError(
      'INVALID_VALUE',
      'Invalid alpha channel value. Expected a <number> or <percentage>.',
      span,
    ),
  };
}

function parseRgbChannelToken(
  token: SignificantToken,
  channelName: 'r' | 'g' | 'b',
  warnings: GradientParseWarning[],
):
  | { readonly ok: true; readonly value: number; readonly tokenKind: 'number' | 'percentage' }
  | { readonly ok: false; readonly error: GradientParseError } {
  const span = spanOfToken(token);
  if (token.kind === 'number') {
    if (token.value < 0) {
      warnings.push(createClampWarning(channelName, token.raw, 0, span));
      return { ok: true, value: 0, tokenKind: 'number' };
    }
    if (token.value > 255) {
      warnings.push(createClampWarning(channelName, token.raw, 255, span));
      return { ok: true, value: 255, tokenKind: 'number' };
    }
    return { ok: true, value: token.value === 0 ? 0 : token.value, tokenKind: 'number' };
  }
  if (token.kind === 'percentage') {
    if (token.value < 0) {
      warnings.push(createClampWarning(channelName, `${token.raw}%`, 0, span));
      return { ok: true, value: 0, tokenKind: 'percentage' };
    }
    if (token.value > 100) {
      warnings.push(createClampWarning(channelName, `${token.raw}%`, 255, span));
      return { ok: true, value: 255, tokenKind: 'percentage' };
    }
    if (token.value === 0) {
      return { ok: true, value: 0, tokenKind: 'percentage' };
    }
    if (token.value === 100) {
      return { ok: true, value: 255, tokenKind: 'percentage' };
    }
    // Multiply by exact integer 255 before dividing by exact integer 100 to avoid binary 2.55 rounding drift.
    return { ok: true, value: (token.value * 255) / 100, tokenKind: 'percentage' };
  }
  return {
    ok: false,
    error: createError(
      'INVALID_VALUE',
      `Invalid RGB channel "${channelName}". Expected a <number> or <percentage>.`,
      span,
    ),
  };
}

function splitModernAndLegacyColorArgs(
  args: readonly SignificantToken[],
  fnName: string,
  fnSpan: ParseSourceSpan,
):
  | {
      readonly ok: true;
      readonly legacy: boolean;
      readonly channels: readonly [SignificantToken, SignificantToken, SignificantToken];
      readonly alpha?: SignificantToken;
    }
  | { readonly ok: false; readonly error: GradientParseError } {
  if (args.length === 0) {
    return {
      ok: false,
      error: createError('SYNTAX_ERROR', `Empty arguments in "${fnName}()".`, fnSpan),
    };
  }

  const unsupported = findUnsupportedInsideColorArgs(args);
  if (unsupported !== null) {
    return { ok: false, error: unsupported };
  }

  let hasTopLevelComma = false;
  let slashIndex = -1;
  let depth = 0;

  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token.kind === 'function' || token.kind === 'lparen') {
      depth += 1;
      continue;
    }
    if (token.kind === 'rparen') {
      depth -= 1;
      continue;
    }
    if (depth === 0) {
      if (token.kind === 'comma') {
        hasTopLevelComma = true;
      } else if (token.kind === 'slash') {
        if (slashIndex !== -1) {
          return {
            ok: false,
            error: createError(
              'SYNTAX_ERROR',
              `Unexpected extra "/" in "${fnName}()".`,
              spanOfToken(token),
            ),
          };
        }
        slashIndex = i;
      }
    }
  }

  if (hasTopLevelComma && slashIndex !== -1) {
    return {
      ok: false,
      error: createError(
        'SYNTAX_ERROR',
        `Cannot mix comma-separated legacy syntax and "/" alpha syntax in "${fnName}()".`,
        spanOfToken(args[slashIndex]),
      ),
    };
  }

  if (hasTopLevelComma) {
    const { segments, commaSpans } = splitTopLevelByComma(args);
    if (segments.length !== 3 && segments.length !== 4) {
      return {
        ok: false,
        error: createError(
          'SYNTAX_ERROR',
          `Expected 3 or 4 comma-separated arguments in "${fnName}()" (found ${segments.length}).`,
          fnSpan,
        ),
      };
    }
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      if (seg.length === 0) {
        const errSpan = commaSpans[Math.min(i, commaSpans.length - 1)] ?? fnSpan;
        return {
          ok: false,
          error: createError('SYNTAX_ERROR', `Empty argument in "${fnName}()".`, errSpan),
        };
      }
      if (seg.length !== 1) {
        return {
          ok: false,
          error: createError(
            'SYNTAX_ERROR',
            `Expected a single value per comma-separated argument in "${fnName}()".`,
            spanOfTokens(seg, fnSpan),
          ),
        };
      }
    }
    return {
      ok: true,
      legacy: true,
      channels: [segments[0][0], segments[1][0], segments[2][0]],
      ...(segments.length === 4 ? { alpha: segments[3][0] } : {}),
    };
  }

  // Modern space-separated syntax
  const channelTokens = slashIndex === -1 ? args : args.slice(0, slashIndex);
  const alphaTokens = slashIndex === -1 ? [] : args.slice(slashIndex + 1);

  if (channelTokens.length !== 3) {
    return {
      ok: false,
      error: createError(
        'SYNTAX_ERROR',
        `Expected 3 space-separated channel values in "${fnName}()" (found ${channelTokens.length}).`,
        spanOfTokens(channelTokens, fnSpan),
      ),
    };
  }

  if (slashIndex !== -1 && alphaTokens.length !== 1) {
    return {
      ok: false,
      error: createError(
        'SYNTAX_ERROR',
        `Expected a single alpha value after "/" in "${fnName}()".`,
        alphaTokens.length > 0 ? spanOfTokens(alphaTokens, fnSpan) : spanOfToken(args[slashIndex]),
      ),
    };
  }

  return {
    ok: true,
    legacy: false,
    channels: [channelTokens[0], channelTokens[1], channelTokens[2]],
    ...(slashIndex !== -1 ? { alpha: alphaTokens[0] } : {}),
  };
}

function parseRgbFunction(
  fnName: string,
  args: readonly SignificantToken[],
  fnSpan: ParseSourceSpan,
  nextIndex: number,
): ParseColorResult {
  const split = splitModernAndLegacyColorArgs(args, fnName, fnSpan);
  if (!split.ok) {
    return { ok: false, error: split.error };
  }

  const warnings: GradientParseWarning[] = [];
  const rRes = parseRgbChannelToken(split.channels[0], 'r', warnings);
  if (!rRes.ok) {
    return { ok: false, error: rRes.error };
  }
  const gRes = parseRgbChannelToken(split.channels[1], 'g', warnings);
  if (!gRes.ok) {
    return { ok: false, error: gRes.error };
  }
  const bRes = parseRgbChannelToken(split.channels[2], 'b', warnings);
  if (!bRes.ok) {
    return { ok: false, error: bRes.error };
  }

  if (split.legacy) {
    if (rRes.tokenKind !== gRes.tokenKind || rRes.tokenKind !== bRes.tokenKind) {
      return {
        ok: false,
        error: createError(
          'INVALID_VALUE',
          `Legacy comma-separated "${fnName}()" cannot mix <number> and <percentage> RGB channels.`,
          fnSpan,
        ),
      };
    }
  }

  let alphaValue = 1;
  if (split.alpha !== undefined) {
    const aRes = parseAlphaToken(split.alpha, warnings);
    if (!aRes.ok) {
      return { ok: false, error: aRes.error };
    }
    alphaValue = aRes.value;
  }

  return {
    ok: true,
    color: srgb(rRes.value, gRes.value, bRes.value, alphaValue),
    nextIndex,
    span: fnSpan,
    warnings,
  };
}

function parseHslHueToken(
  token: SignificantToken,
):
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly error: GradientParseError } {
  const span = spanOfToken(token);
  if (token.kind === 'number') {
    const deg = convertCssHueToDegrees(token.value, 'deg');
    if (!Number.isFinite(deg)) {
      return {
        ok: false,
        error: createError('INVALID_VALUE', `HSL hue "${token.raw}" is not a finite angle.`, span),
      };
    }
    return { ok: true, value: deg };
  }
  if (token.kind === 'dimension') {
    if (!isAngleUnit(token.lowerUnit)) {
      return {
        ok: false,
        error: createError(
          'INVALID_VALUE',
          `Invalid HSL hue angle unit "${token.unit}". Expected deg, rad, grad, or turn.`,
          span,
        ),
      };
    }
    const deg = convertCssHueToDegrees(token.value, token.lowerUnit);
    if (!Number.isFinite(deg)) {
      return {
        ok: false,
        error: createError(
          'INVALID_VALUE',
          `HSL hue "${token.rawNumber}${token.unit}" is not a finite angle.`,
          span,
        ),
      };
    }
    return { ok: true, value: deg };
  }
  return {
    ok: false,
    error: createError(
      'INVALID_VALUE',
      'Invalid HSL hue value. Expected a <number> or <angle>.',
      span,
    ),
  };
}

function parseHslSaturationOrLightnessToken(
  token: SignificantToken,
  channelName: 's' | 'l',
  legacy: boolean,
  warnings: GradientParseWarning[],
):
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly error: GradientParseError } {
  const span = spanOfToken(token);
  let rawValue: number;
  let rawLabel: string;

  if (token.kind === 'percentage') {
    rawValue = token.value;
    rawLabel = `${token.raw}%`;
  } else if (token.kind === 'number') {
    if (legacy) {
      return {
        ok: false,
        error: createError(
          'INVALID_VALUE',
          `Legacy comma-separated HSL requires a <percentage> for channel "${channelName}".`,
          span,
        ),
      };
    }
    rawValue = token.value;
    rawLabel = token.raw;
  } else {
    return {
      ok: false,
      error: createError(
        'INVALID_VALUE',
        `Invalid HSL channel "${channelName}". Expected ${legacy ? 'a <percentage>' : 'a <percentage> or <number>'}.`,
        span,
      ),
    };
  }

  if (channelName === 's') {
    // CSS Color 4 §7: For historical reasons, negative saturation is clamped to 0% at parsed-value time.
    if (rawValue < 0) {
      warnings.push(createClampWarning('s', rawLabel, 0, span));
      return { ok: true, value: 0 };
    }
    // CSS Color 4 §7: Saturation > 100% is NOT clamped at parse time (out-of-gamut HSL color).
    if (rawValue > 100) {
      return {
        ok: false,
        error: createError(
          'UNSUPPORTED_SYNTAX',
          `Out-of-gamut HSL saturation (${rawLabel} > 100%) is not supported by the current sRGB-gamut Core model.`,
          span,
        ),
      };
    }
    return { ok: true, value: rawValue === 0 ? 0 : rawValue };
  }

  // CSS Color 4 §7: Lightness outside [0%, 100%] is NOT clamped at parse time (out-of-gamut HSL color).
  if (rawValue < 0 || rawValue > 100) {
    return {
      ok: false,
      error: createError(
        'UNSUPPORTED_SYNTAX',
        `Out-of-gamut HSL lightness (${rawLabel} outside [0%, 100%]) is not supported by the current sRGB-gamut Core model.`,
        span,
      ),
    };
  }
  return { ok: true, value: rawValue === 0 ? 0 : rawValue };
}

function parseHslFunction(
  fnName: string,
  args: readonly SignificantToken[],
  fnSpan: ParseSourceSpan,
  nextIndex: number,
): ParseColorResult {
  const split = splitModernAndLegacyColorArgs(args, fnName, fnSpan);
  if (!split.ok) {
    return { ok: false, error: split.error };
  }

  const warnings: GradientParseWarning[] = [];
  const hRes = parseHslHueToken(split.channels[0]);
  if (!hRes.ok) {
    return { ok: false, error: hRes.error };
  }
  const sRes = parseHslSaturationOrLightnessToken(split.channels[1], 's', split.legacy, warnings);
  if (!sRes.ok) {
    return { ok: false, error: sRes.error };
  }
  const lRes = parseHslSaturationOrLightnessToken(split.channels[2], 'l', split.legacy, warnings);
  if (!lRes.ok) {
    return { ok: false, error: lRes.error };
  }

  let alphaValue = 1;
  if (split.alpha !== undefined) {
    const aRes = parseAlphaToken(split.alpha, warnings);
    if (!aRes.ok) {
      return { ok: false, error: aRes.error };
    }
    alphaValue = aRes.value;
  }

  return {
    ok: true,
    color: hsl(hRes.value, sRes.value, lRes.value, alphaValue),
    nextIndex,
    span: fnSpan,
    warnings,
  };
}

function parseHexColorToken(
  hexValue: string,
  span: ParseSourceSpan,
  nextIndex: number,
): ParseColorResult {
  if (!HEX_DIGITS_PATTERN.test(hexValue)) {
    return {
      ok: false,
      error: createError('INVALID_VALUE', `Invalid hex color "#${hexValue}".`, span),
    };
  }

  const len = hexValue.length;
  if (len === 3) {
    const r = Number.parseInt(hexValue[0] + hexValue[0], 16);
    const g = Number.parseInt(hexValue[1] + hexValue[1], 16);
    const b = Number.parseInt(hexValue[2] + hexValue[2], 16);
    return { ok: true, color: srgb(r, g, b, 1), nextIndex, span, warnings: [] };
  }
  if (len === 4) {
    const r = Number.parseInt(hexValue[0] + hexValue[0], 16);
    const g = Number.parseInt(hexValue[1] + hexValue[1], 16);
    const b = Number.parseInt(hexValue[2] + hexValue[2], 16);
    const aByte = Number.parseInt(hexValue[3] + hexValue[3], 16);
    const alpha = aByte === 0 ? 0 : aByte === 255 ? 1 : aByte / 255;
    return { ok: true, color: srgb(r, g, b, alpha), nextIndex, span, warnings: [] };
  }
  if (len === 6) {
    const r = Number.parseInt(hexValue.slice(0, 2), 16);
    const g = Number.parseInt(hexValue.slice(2, 4), 16);
    const b = Number.parseInt(hexValue.slice(4, 6), 16);
    return { ok: true, color: srgb(r, g, b, 1), nextIndex, span, warnings: [] };
  }
  if (len === 8) {
    const r = Number.parseInt(hexValue.slice(0, 2), 16);
    const g = Number.parseInt(hexValue.slice(2, 4), 16);
    const b = Number.parseInt(hexValue.slice(4, 6), 16);
    const aByte = Number.parseInt(hexValue.slice(6, 8), 16);
    const alpha = aByte === 0 ? 0 : aByte === 255 ? 1 : aByte / 255;
    return { ok: true, color: srgb(r, g, b, alpha), nextIndex, span, warnings: [] };
  }

  return {
    ok: false,
    error: createError(
      'INVALID_VALUE',
      `Invalid hex color "#${hexValue}". Expected 3, 4, 6, or 8 hex digits.`,
      span,
    ),
  };
}

export function parseColorAt(
  tokens: readonly SignificantToken[],
  startIndex: number,
  fallbackSpan: ParseSourceSpan,
): ParseColorResult {
  const token = tokens[startIndex];
  if (token === undefined) {
    return {
      ok: false,
      error: createError('SYNTAX_ERROR', 'Expected a CSS <color>.', fallbackSpan),
    };
  }

  if (token.kind === 'hash') {
    return parseHexColorToken(token.value, spanOfToken(token), startIndex + 1);
  }

  if (token.kind === 'ident') {
    const span = spanOfToken(token);
    if (token.lowerValue === 'transparent') {
      return {
        ok: true,
        color: srgb(0, 0, 0, 0),
        nextIndex: startIndex + 1,
        span,
        warnings: [],
      };
    }
    const namedRgb = lookupNamedColorRgb(token.lowerValue);
    if (namedRgb !== null) {
      return {
        ok: true,
        color: srgb(namedRgb[0], namedRgb[1], namedRgb[2], 1),
        nextIndex: startIndex + 1,
        span,
        warnings: [],
      };
    }
    if (UNSUPPORTED_CSS_COLOR_KEYWORDS.has(token.lowerValue)) {
      return {
        ok: false,
        error: createError(
          'UNSUPPORTED_SYNTAX',
          `CSS color keyword "${token.value}" is not supported.`,
          span,
        ),
      };
    }
    return {
      ok: false,
      error: createError('INVALID_VALUE', `Unknown CSS color keyword "${token.value}".`, span),
    };
  }

  if (token.kind === 'function') {
    const call = extractFunctionCall(tokens, startIndex);
    if (call === null) {
      return {
        ok: false,
        error: createError(
          'SYNTAX_ERROR',
          `Unclosed color function "${token.name}()".`,
          spanOfToken(token),
        ),
      };
    }
    const nextIndex = call.endIndex + 1;
    if (token.lowerName === 'rgb' || token.lowerName === 'rgba') {
      return parseRgbFunction(token.name, call.args, call.span, nextIndex);
    }
    if (token.lowerName === 'hsl' || token.lowerName === 'hsla') {
      return parseHslFunction(token.name, call.args, call.span, nextIndex);
    }
    if (
      UNSUPPORTED_CSS_COLOR_FUNCTIONS.has(token.lowerName) ||
      UNSUPPORTED_CSS_VALUE_FUNCTIONS.has(token.lowerName)
    ) {
      return {
        ok: false,
        error: createError(
          'UNSUPPORTED_SYNTAX',
          `CSS function "${token.name}()" is not supported.`,
          call.span,
        ),
      };
    }
    return {
      ok: false,
      error: createError(
        'INVALID_VALUE',
        `Unknown CSS color function "${token.name}()".`,
        call.span,
      ),
    };
  }

  return {
    ok: false,
    error: createError('SYNTAX_ERROR', 'Expected a CSS <color>.', spanOfToken(token)),
  };
}
