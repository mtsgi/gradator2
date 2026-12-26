import {
  angle,
  circleRadialRadiusSize,
  createColorStop,
  createConicGradient,
  createLinearGradient,
  createRadialGradient,
  ellipseRadialRadiiSize,
  gradientPosition,
  horizontalEdgeOffset,
  hsl,
  length,
  linearSideOrCornerDirection,
  percentage,
  positionValue,
  radialExtentSize,
  srgb,
  verticalKeyword,
} from '@gradator/core';
import { isGradientSerializeSuccess, serializeGradient } from '@gradator/css';

export function runGradientModelsExample(): {
  readonly linearCss: string;
  readonly radialCircleCss: string;
  readonly radialEllipseCss: string;
  readonly conicCss: string;
} {
  const linear = createLinearGradient({
    id: 'linear-diagonal',
    direction: linearSideOrCornerDirection('top right'),
    stops: [
      createColorStop({ id: 'l1', color: srgb(15, 23, 42) }),
      createColorStop({ id: 'l2', color: srgb(99, 102, 241), position: percentage(100) }),
    ],
  });

  const radialCircle = createRadialGradient({
    id: 'radial-spot',
    shape: 'circle',
    size: circleRadialRadiusSize(length(160, 'px')),
    position: gradientPosition(
      horizontalEdgeOffset('right', length(24, 'px')),
      verticalKeyword('top'),
    ),
    stops: [
      createColorStop({ id: 'r1', color: srgb(129, 140, 248, 0.9), position: percentage(0) }),
      createColorStop({ id: 'r2', color: srgb(17, 19, 24, 0), position: percentage(100) }),
    ],
  });

  const radialEllipse = createRadialGradient({
    id: 'radial-ellipse',
    shape: 'ellipse',
    size: ellipseRadialRadiiSize(percentage(70), length(120, 'px')),
    stops: [
      createColorStop({ id: 'e1', color: hsl(199, 89, 48), position: percentage(0) }),
      createColorStop({ id: 'e2', color: hsl(262, 83, 58), position: percentage(100) }),
    ],
  });

  const conic = createConicGradient({
    id: 'conic-wheel',
    angle: angle(0.25, 'turn'),
    position: gradientPosition(positionValue(percentage(50)), positionValue(percentage(50))),
    stops: [
      createColorStop({ id: 'c1', color: srgb(56, 189, 248), position: angle(0, 'deg') }),
      createColorStop({ id: 'c2', color: srgb(129, 140, 248), position: percentage(50) }),
      createColorStop({ id: 'c3', color: srgb(236, 72, 153), position: angle(360, 'deg') }),
    ],
  });

  const radialExtent = createRadialGradient({
    id: 'radial-extent-check',
    size: radialExtentSize('closest-side'),
    stops: radialEllipse.stops,
  });

  const results = [linear, radialCircle, radialEllipse, conic, radialExtent].map((item) => {
    const out = serializeGradient(item);
    if (!isGradientSerializeSuccess(out)) {
      throw new Error(`Unexpected serialize failure for ${item.id}`);
    }
    return out.css;
  });

  return {
    linearCss: results[0] ?? '',
    radialCircleCss: results[1] ?? '',
    radialEllipseCss: results[2] ?? '',
    conicCss: results[3] ?? '',
  };
}
