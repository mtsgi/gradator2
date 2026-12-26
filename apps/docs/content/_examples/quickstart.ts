import {
  angle,
  createColorStop,
  createLinearGradient,
  hsl,
  linearAngleDirection,
  percentage,
  srgb,
} from '@gradator/core';
import {
  isGradientSerializeSuccess,
  isParseGradientSuccess,
  parseGradient,
  serializeDeclaration,
  serializeGradient,
} from '@gradator/css';

export function runQuickstart(): {
  readonly css: string;
  readonly declaration: string;
  readonly roundTrippedCss: string;
} {
  const gradient = createLinearGradient({
    id: 'hero-gradient',
    direction: linearAngleDirection(angle(135, 'deg')),
    stops: [
      createColorStop({ id: 'stop-1', color: srgb(56, 189, 248), position: percentage(0) }),
      createColorStop({ id: 'stop-2', color: hsl(239, 89, 74), position: percentage(50) }),
      createColorStop({ id: 'stop-3', color: srgb(236, 72, 153), position: percentage(100) }),
    ],
  });

  const serialized = serializeGradient(gradient);
  if (!isGradientSerializeSuccess(serialized)) {
    throw new Error(serialized.errors.map((issue) => issue.message).join('; '));
  }

  const declaration = serializeDeclaration(gradient);
  if (!isGradientSerializeSuccess(declaration)) {
    throw new Error(declaration.errors.map((issue) => issue.message).join('; '));
  }

  const parsed = parseGradient(serialized.css);
  if (!isParseGradientSuccess(parsed)) {
    throw new Error(parsed.errors.map((issue) => issue.message).join('; '));
  }

  const reserialized = serializeGradient(parsed.gradient);
  if (!isGradientSerializeSuccess(reserialized)) {
    throw new Error(reserialized.errors.map((issue) => issue.message).join('; '));
  }

  return {
    css: serialized.css,
    declaration: declaration.css,
    roundTrippedCss: reserialized.css,
  };
}
