import {
  angle,
  createColorHint,
  createColorStop,
  createConicGradient,
  createLinearGradient,
  length,
  linearAngleDirection,
  percentage,
  srgb,
} from '@gradator/core';
import { isGradientSerializeSuccess, serializeGradient } from '@gradator/css';

export function runRepeatingAndHintsExample(): {
  readonly repeatingStripeCss: string;
  readonly mixedUnitsWithHintCss: string;
  readonly repeatingConicCss: string;
} {
  const repeatingStripe = createLinearGradient({
    id: 'stripe',
    repeating: true,
    direction: linearAngleDirection(angle(45, 'deg')),
    stops: [
      createColorStop({ id: 's1', color: srgb(99, 102, 241), position: length(0, 'px') }),
      createColorStop({ id: 's2', color: srgb(99, 102, 241), position: length(16, 'px') }),
      createColorStop({ id: 's3', color: srgb(35, 38, 44), position: length(16, 'px') }),
      createColorStop({ id: 's4', color: srgb(35, 38, 44), position: length(32, 'px') }),
    ],
  });

  const mixedWithHint = createLinearGradient({
    id: 'mixed-hint',
    direction: linearAngleDirection(angle(90, 'deg')),
    stops: [
      createColorStop({ id: 'm1', color: srgb(56, 189, 248), position: length(24, 'px') }),
      createColorHint({ id: 'h1', position: percentage(35) }),
      createColorStop({ id: 'm2', color: srgb(236, 72, 153), position: percentage(100) }),
    ],
  });

  const repeatingConic = createConicGradient({
    id: 'conic-rays',
    repeating: true,
    stops: [
      createColorStop({ id: 'rc1', color: srgb(129, 140, 248), position: angle(0, 'deg') }),
      createColorStop({ id: 'rc2', color: srgb(129, 140, 248), position: angle(15, 'deg') }),
      createColorStop({ id: 'rc3', color: srgb(23, 25, 30), position: angle(15, 'deg') }),
      createColorStop({ id: 'rc4', color: srgb(23, 25, 30), position: angle(30, 'deg') }),
    ],
  });

  const stripeOut = serializeGradient(repeatingStripe);
  const mixedOut = serializeGradient(mixedWithHint);
  const conicOut = serializeGradient(repeatingConic);

  if (
    !isGradientSerializeSuccess(stripeOut) ||
    !isGradientSerializeSuccess(mixedOut) ||
    !isGradientSerializeSuccess(conicOut)
  ) {
    throw new Error('Expected repeating and hint examples to serialize cleanly');
  }

  return {
    repeatingStripeCss: stripeOut.css,
    mixedUnitsWithHintCss: mixedOut.css,
    repeatingConicCss: conicOut.css,
  };
}
