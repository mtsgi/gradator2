import {
  GRADATOR_CORE_VERSION,
  angle,
  createColorStop,
  createLinearGradient,
  linearAngleDirection,
  percentage,
  srgb,
} from '@gradator/core';
import { describe, expect, it } from 'vite-plus/test';
import * as css from './index.ts';
import {
  CSS_COLOR_FORMATS,
  DEFAULT_DECLARATION_PROPERTY,
  DEFAULT_SERIALIZE_PRECISION,
  GRADATOR_CSS_VERSION,
  GRADIENT_SERIALIZE_OPTION_ERROR_CODE,
  formatGradientFunctionName,
  getCssPackageInfo,
  isGradientSerializeFailure,
  isGradientSerializeOptionError,
  isGradientSerializeSuccess,
  serializeDeclaration,
  serializeGradient,
} from './index.ts';

describe('@gradator/css', () => {
  it('integrates with @gradator/core and returns CSS package metadata', () => {
    const info = getCssPackageInfo();
    expect(info.name).toBe('@gradator/css');
    expect(info.version).toBe(GRADATOR_CSS_VERSION);
    expect(info.coreVersion).toBe(GRADATOR_CORE_VERSION);
    expect(info.supportedKinds).toEqual(['linear', 'radial', 'conic']);
  });

  it('formats CSS gradient function names', () => {
    expect(formatGradientFunctionName('linear')).toBe('linear-gradient');
    expect(formatGradientFunctionName('radial', true)).toBe('repeating-radial-gradient');
    expect(formatGradientFunctionName('conic', true)).toBe('repeating-conic-gradient');
  });

  it('re-exports serializer APIs and excludes internal helpers from public exports', () => {
    const gradient = createLinearGradient({
      id: 'entry-grad',
      direction: linearAngleDirection(angle(135, 'deg')),
      stops: [
        createColorStop({ id: 's1', color: srgb(255, 87, 34), position: percentage(0) }),
        createColorStop({ id: 's2', color: srgb(33, 150, 243), position: percentage(100) }),
      ],
    });

    const serialized = serializeGradient(gradient);
    expect(isGradientSerializeSuccess(serialized)).toBe(true);
    if (!serialized.ok) {
      throw new Error('Expected serializeGradient to succeed.');
    }
    expect(serialized.css).toBe('linear-gradient(135deg, rgb(255 87 34) 0%, rgb(33 150 243) 100%)');

    const declaration = serializeDeclaration(gradient);
    expect(isGradientSerializeSuccess(declaration)).toBe(true);
    if (!declaration.ok) {
      throw new Error('Expected serializeDeclaration to succeed.');
    }
    expect(declaration.css).toBe(
      'background-image: linear-gradient(135deg, rgb(255 87 34) 0%, rgb(33 150 243) 100%);',
    );

    const failed = serializeDeclaration(gradient, { property: 'bad; prop' });
    expect(isGradientSerializeFailure(failed)).toBe(true);
    if (failed.ok) {
      throw new Error('Expected serializeDeclaration to fail.');
    }
    expect(failed.errors.some(isGradientSerializeOptionError)).toBe(true);

    expect(CSS_COLOR_FORMATS).toEqual(['modern', 'legacy']);
    expect(DEFAULT_SERIALIZE_PRECISION).toBeNull();
    expect(DEFAULT_DECLARATION_PROPERTY).toBe('background-image');
    expect(GRADIENT_SERIALIZE_OPTION_ERROR_CODE).toBe('INVALID_SERIALIZE_OPTION');

    // Internal serializer helpers and test-only fixtures must not be exposed publicly
    expect('formatNumber' in css).toBe(false);
    expect('formatValidatedGradient' in css).toBe(false);
    expect('isValidCssPropertyName' in css).toBe(false);
    expect('resolveSerializeGradientOptions' in css).toBe(false);
    expect('resolveSerializeDeclarationOptions' in css).toBe(false);
    expect('GRADIENT_FIXTURES' in css).toBe(false);
    expect('LINEAR_GRADIENT_FIXTURES' in css).toBe(false);
    expect('RADIAL_GRADIENT_FIXTURES' in css).toBe(false);
    expect('CONIC_GRADIENT_FIXTURES' in css).toBe(false);
    expect('PARSER_ROUND_TRIP_MODES' in css).toBe(false);
  });
});
