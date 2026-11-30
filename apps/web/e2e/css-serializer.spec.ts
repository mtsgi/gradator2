import {
  angle,
  circleRadialRadiusSize,
  createColorHint,
  createColorStop,
  createConicGradient,
  createLinearGradient,
  createRadialGradient,
  ellipseRadialRadiiSize,
  gradientPosition,
  horizontalEdgeOffset,
  horizontalKeyword,
  hsl,
  length,
  linearAngleDirection,
  linearSideOrCornerDirection,
  percentage,
  positionValue,
  radialExtentSize,
  srgb,
  verticalEdgeOffset,
  verticalKeyword,
} from '@gradator/core';
import { serializeGradient, type SerializeGradientOptions } from '@gradator/css';
import { expect, test } from '@playwright/test';

interface SerializedCase {
  readonly label: string;
  readonly css: string;
}

function buildSerializedCase(
  label: string,
  gradient: Parameters<typeof serializeGradient>[0],
  options?: SerializeGradientOptions,
): SerializedCase {
  const result = serializeGradient(gradient, options);
  if (!result.ok) {
    throw new Error(`Failed to serialize case "${label}": ${JSON.stringify(result.errors)}`);
  }
  return { label, css: result.css };
}

test('browser CSS.supports accepts representative serialized CSS gradients', async ({ page }) => {
  const cases: readonly SerializedCase[] = [
    buildSerializedCase(
      'linear with angle, color hint, and modern sRGB/HSL alpha',
      createLinearGradient({
        id: 'e2e-lin-modern',
        direction: linearAngleDirection(angle(135, 'deg')),
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 87, 34, 0.8), position: percentage(0) }),
          createColorHint({ id: 'h1', position: percentage(45) }),
          createColorStop({ id: 's2', color: hsl(260, 80, 55, 0.5), position: percentage(100) }),
        ],
      }),
    ),
    buildSerializedCase(
      'repeating linear with side-or-corner and legacy color format',
      createLinearGradient({
        id: 'e2e-lin-legacy',
        repeating: true,
        direction: linearSideOrCornerDirection('bottom right'),
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0, 0.75), position: percentage(0) }),
          createColorHint({ id: 'h1', position: length(15, 'px') }),
          createColorStop({ id: 's2', color: hsl(200, 90, 50, 0.25), position: length(30, 'px') }),
        ],
      }),
      { colorFormat: 'legacy' },
    ),
    buildSerializedCase(
      'radial with omitted shape and single length radius (implicit circle)',
      createRadialGradient({
        id: 'e2e-rad-len',
        size: circleRadialRadiusSize(length(60, 'px')),
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 255, 255), position: percentage(0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 0, 0), position: percentage(100) }),
        ],
      }),
    ),
    buildSerializedCase(
      'radial with omitted shape and ellipse radii + 4-value position (edge-offset + keyword)',
      createRadialGradient({
        id: 'e2e-rad-radii-pos4',
        size: ellipseRadialRadiiSize(length(80, 'px'), percentage(40)),
        position: gradientPosition(
          horizontalEdgeOffset('right', length(20, 'px')),
          verticalKeyword('center'),
        ),
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
          createColorHint({ id: 'h1', position: percentage(35) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
        ],
      }),
    ),
    buildSerializedCase(
      'radial with omitted shape, extent keyword, and 4-value position (value + edge-offset)',
      createRadialGradient({
        id: 'e2e-rad-extent-pos4',
        size: radialExtentSize('closest-side'),
        position: gradientPosition(
          positionValue(percentage(25)),
          verticalEdgeOffset('bottom', length(12, 'px')),
        ),
        stops: [
          createColorStop({ id: 's1', color: hsl(120, 100, 40) }),
          createColorStop({ id: 's2', color: hsl(240, 100, 50) }),
        ],
      }),
    ),
    buildSerializedCase(
      'repeating radial with explicit circle and 4-value position (edge-offset + edge-offset)',
      createRadialGradient({
        id: 'e2e-rad-repeat',
        repeating: true,
        shape: 'circle',
        size: radialExtentSize('farthest-corner'),
        position: gradientPosition(
          horizontalEdgeOffset('left', length(10, 'px')),
          verticalEdgeOffset('top', percentage(15)),
        ),
        stops: [
          createColorStop({ id: 's1', color: srgb(255, 0, 0), position: percentage(0) }),
          createColorStop({ id: 's2', color: srgb(0, 0, 255), position: percentage(20) }),
        ],
      }),
    ),
    buildSerializedCase(
      'conic with from angle, 4-value position, color hint, and modern colors',
      createConicGradient({
        id: 'e2e-conic-modern',
        angle: angle(0.25, 'turn'),
        position: gradientPosition(
          horizontalEdgeOffset('right', length(16, 'px')),
          verticalKeyword('bottom'),
        ),
        stops: [
          createColorStop({ id: 'c1', color: hsl(0, 100, 50), position: angle(0, 'deg') }),
          createColorHint({ id: 'h1', position: angle(90, 'deg') }),
          createColorStop({ id: 'c2', color: hsl(180, 100, 50, 0.6), position: percentage(50) }),
          createColorStop({ id: 'c3', color: srgb(255, 0, 0), position: angle(1, 'turn') }),
        ],
      }),
    ),
    buildSerializedCase(
      'repeating conic with legacy colors and radian/gradian stops',
      createConicGradient({
        id: 'e2e-conic-legacy',
        repeating: true,
        angle: angle(45, 'deg'),
        position: gradientPosition(horizontalKeyword('center'), verticalKeyword('center')),
        stops: [
          createColorStop({ id: 'c1', color: srgb(255, 0, 0, 0.9), position: angle(0, 'grad') }),
          createColorStop({ id: 'c2', color: hsl(240, 100, 50, 0.4), position: angle(0.5, 'rad') }),
        ],
      }),
      { colorFormat: 'legacy' },
    ),
  ];

  await page.goto('/');

  const supportResults = await page.evaluate((items) => {
    return items.map((item) => ({
      label: item.label,
      css: item.css,
      supported: CSS.supports('background-image', item.css),
    }));
  }, cases);

  for (const item of supportResults) {
    expect(item.supported, `CSS.supports('background-image', "${item.css}") [${item.label}]`).toBe(
      true,
    );
  }
});
