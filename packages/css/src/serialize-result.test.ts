import { describe, expect, expectTypeOf, it } from 'vite-plus/test';
import {
  CSS_COLOR_FORMATS,
  DEFAULT_DECLARATION_PROPERTY,
  DEFAULT_SERIALIZE_PRECISION,
  GRADIENT_SERIALIZE_OPTION_ERROR_CODE,
  isGradientSerializeFailure,
  isGradientSerializeOptionError,
  isGradientSerializeSuccess,
  type CssColorFormat,
  type GradientSerializeError,
  type GradientSerializeFailure,
  type GradientSerializeOptionError,
  type GradientSerializeResult,
  type GradientSerializeSuccess,
} from './serialize-result.ts';

describe('serialize-result', () => {
  it('exposes color format, default, and error code constants consistently', () => {
    expect(CSS_COLOR_FORMATS).toEqual(['modern', 'legacy']);
    expect(DEFAULT_SERIALIZE_PRECISION).toBeNull();
    expect(DEFAULT_DECLARATION_PROPERTY).toBe('background-image');
    expect(GRADIENT_SERIALIZE_OPTION_ERROR_CODE).toBe('INVALID_SERIALIZE_OPTION');

    expectTypeOf(CSS_COLOR_FORMATS).toEqualTypeOf<readonly ['modern', 'legacy']>();
    expectTypeOf<CssColorFormat>().toEqualTypeOf<'modern' | 'legacy'>();
  });

  it('narrows GradientSerializeResult and GradientSerializeError via type guards', () => {
    const success: GradientSerializeResult = {
      ok: true,
      css: 'linear-gradient(rgb(255 0 0), rgb(0 0 255))',
      warnings: [],
    };
    const optionError: GradientSerializeOptionError = {
      severity: 'error',
      code: 'INVALID_SERIALIZE_OPTION',
      message: 'Invalid precision.',
      path: 'options.precision',
    };
    const failure: GradientSerializeResult = {
      ok: false,
      errors: [
        {
          severity: 'error',
          code: 'INSUFFICIENT_COLOR_STOPS',
          message: 'Gradient requires at least 2 color stops.',
          path: 'stops',
        },
        optionError,
      ],
      warnings: [],
    };

    expect(isGradientSerializeSuccess(success)).toBe(true);
    expect(isGradientSerializeFailure(success)).toBe(false);
    expect(isGradientSerializeSuccess(failure)).toBe(false);
    expect(isGradientSerializeFailure(failure)).toBe(true);

    const inspectResult = (result: GradientSerializeResult): string => {
      if (isGradientSerializeSuccess(result)) {
        expectTypeOf(result).toEqualTypeOf<GradientSerializeSuccess>();
        return `ok:${result.css}`;
      }
      if (isGradientSerializeFailure(result)) {
        expectTypeOf(result).toEqualTypeOf<GradientSerializeFailure>();
        return `err:${result.errors.length}`;
      }
      return '';
    };

    expect(inspectResult(success)).toBe('ok:linear-gradient(rgb(255 0 0), rgb(0 0 255))');
    expect(inspectResult(failure)).toBe('err:2');

    const inspectError = (error: GradientSerializeError): string => {
      if (isGradientSerializeOptionError(error)) {
        expectTypeOf(error).toEqualTypeOf<GradientSerializeOptionError>();
        return `option:${error.path}`;
      }
      return `validation:${error.code}`;
    };

    expect(inspectError(failure.errors[0])).toBe('validation:INSUFFICIENT_COLOR_STOPS');
    expect(inspectError(failure.errors[1])).toBe('option:options.precision');
  });
});
