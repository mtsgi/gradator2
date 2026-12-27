import {
  angle,
  createColorStop,
  createLinearGradient,
  hsl,
  linearAngleDirection,
  percentage,
  srgb,
} from '@gradator/core';
import { isGradientSerializeSuccess, serializeDeclaration, serializeGradient } from '@gradator/css';

export function runSerializerOptionsExample(): {
  readonly modernCss: string;
  readonly legacyRoundedCss: string;
  readonly declarationCss: string;
  readonly customPropertyNoSemicolon: string;
} {
  const gradient = createLinearGradient({
    id: 'brand-card',
    direction: linearAngleDirection(angle(135.125, 'deg')),
    stops: [
      createColorStop({ id: 's1', color: srgb(56, 189, 248, 0.85), position: percentage(0) }),
      createColorStop({ id: 's2', color: hsl(239, 89, 74, 0.75), position: percentage(100) }),
    ],
  });

  const modern = serializeGradient(gradient);
  const legacyRounded = serializeGradient(gradient, {
    colorFormat: 'legacy',
    precision: 1,
  });
  const declaration = serializeDeclaration(gradient, {
    property: 'background',
    colorFormat: 'modern',
  });
  const customProperty = serializeDeclaration(gradient, {
    property: '--hero-surface',
    includeSemicolon: false,
  });

  if (
    !isGradientSerializeSuccess(modern) ||
    !isGradientSerializeSuccess(legacyRounded) ||
    !isGradientSerializeSuccess(declaration) ||
    !isGradientSerializeSuccess(customProperty)
  ) {
    throw new Error('Expected serializer options examples to succeed');
  }

  return {
    modernCss: modern.css,
    legacyRoundedCss: legacyRounded.css,
    declarationCss: declaration.css,
    customPropertyNoSemicolon: customProperty.css,
  };
}
