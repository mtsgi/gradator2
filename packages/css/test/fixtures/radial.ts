import {
  circleRadialRadiusSize,
  createColorHint,
  createColorStop,
  createRadialGradient,
  ellipseRadialRadiiSize,
  gradientPosition,
  horizontalEdgeOffset,
  horizontalKeyword,
  hsl,
  length,
  percentage,
  positionValue,
  radialExtentSize,
  srgb,
  verticalEdgeOffset,
  verticalKeyword,
} from '@gradator/core';
import type { RadialGradientFixture } from './types.ts';

/**
 * `radial-gradient()` / `repeating-radial-gradient()` の代表テストフィクスチャ群。
 *
 * 片軸のみ `edge-offset` を持つ `GradientPosition` は CSS Values 4 準拠の 4 値 `<position>` 構文へ
 * 展開されるため、将来の Parser round-trip では `'semantic-only'` として明確に区別します。
 */
export const RADIAL_GRADIENT_FIXTURES: readonly RadialGradientFixture[] = [
  {
    // shape / size / position をすべて省略した最小 radial-gradient
    id: 'radial-omitted-geometry',
    description: 'ジオメトリ全省略（shape/size/position省略）の単純な radial-gradient',
    gradient: createRadialGradient({
      id: 'radial-omitted-geometry',
      stops: [
        createColorStop({ id: 's1', color: srgb(255, 255, 255), position: percentage(0) }),
        createColorStop({ id: 's2', color: srgb(0, 0, 0), position: percentage(100) }),
      ],
    }),
    canonicalCss: 'radial-gradient(rgb(255 255 255) 0%, rgb(0 0 0) 100%)',
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // CSS 既定値と同値の ellipse farthest-corner at center center も明示されていれば省略しない
    id: 'radial-explicit-defaults',
    description:
      'CSS既定値と同値の ellipse farthest-corner at center center を明示した radial-gradient',
    gradient: createRadialGradient({
      id: 'radial-explicit-defaults',
      shape: 'ellipse',
      size: radialExtentSize('farthest-corner'),
      position: gradientPosition(horizontalKeyword('center'), verticalKeyword('center')),
      stops: [
        createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
        createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
      ],
    }),
    canonicalCss:
      'radial-gradient(ellipse farthest-corner at center center, rgb(255 0 0), rgb(0 0 255))',
    serializer: {
      declarationCss:
        'background-image: radial-gradient(ellipse farthest-corner at center center, rgb(255 0 0), rgb(0 0 255));',
    },
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // 明示 circle・closest-side・数値 2 値 center position・複数 stop・ColorHint
    id: 'radial-circle-extent-position-hint',
    description:
      '明示 circle・closest-side・数値2値 center position・複数stop・ColorHint の radial-gradient',
    gradient: createRadialGradient({
      id: 'radial-circle-extent-position-hint',
      shape: 'circle',
      size: radialExtentSize('closest-side'),
      position: gradientPosition(positionValue(percentage(25)), positionValue(percentage(75))),
      stops: [
        createColorStop({ id: 's1', color: hsl(45, 100, 60), position: percentage(0) }),
        createColorHint({ id: 'h1', position: percentage(35) }),
        createColorStop({ id: 's2', color: hsl(20, 90, 50), position: percentage(60) }),
        createColorStop({ id: 's3', color: hsl(260, 70, 30), position: percentage(100) }),
      ],
    }),
    canonicalCss:
      'radial-gradient(circle closest-side at 25% 75%, hsl(45 100% 60%) 0%, 35%, hsl(20 90% 50%) 60%, hsl(260 70% 30%) 100%)',
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // 明示 circle・単一 <length> 半径・キーワード 2 値 position・半透明 sRGB（legacy確認含む）
    id: 'radial-circle-explicit-length',
    description:
      '明示 circle・単一 length 半径(60px)・キーワード2値 position(left top)・半透明の radial-gradient',
    gradient: createRadialGradient({
      id: 'radial-circle-explicit-length',
      shape: 'circle',
      size: circleRadialRadiusSize(length(60, 'px')),
      position: gradientPosition(horizontalKeyword('left'), verticalKeyword('top')),
      stops: [
        createColorStop({ id: 's1', color: srgb(255, 255, 255), position: percentage(0) }),
        createColorStop({ id: 's2', color: srgb(59, 130, 246, 0.4), position: percentage(100) }),
      ],
    }),
    canonicalCss:
      'radial-gradient(circle 60px at left top, rgb(255 255 255) 0%, rgb(59 130 246 / 0.4) 100%)',
    serializer: {
      legacyCss:
        'radial-gradient(circle 60px at left top, rgb(255, 255, 255) 0%, rgba(59, 130, 246, 0.4) 100%)',
    },
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // shape 省略の単一 <length> 半径（CSS 上は暗黙の円）と完全透過 stop
    id: 'radial-implicit-circle-length',
    description: 'shape省略の単一 length 半径（暗黙の円: 60px）と完全透過 stop の radial-gradient',
    gradient: createRadialGradient({
      id: 'radial-implicit-circle-length',
      size: circleRadialRadiusSize(length(60, 'px')),
      stops: [
        createColorStop({ id: 's1', color: srgb(255, 255, 255), position: percentage(0) }),
        createColorStop({ id: 's2', color: srgb(0, 0, 0, 0), position: percentage(100) }),
      ],
    }),
    canonicalCss: 'radial-gradient(60px, rgb(255 255 255) 0%, rgb(0 0 0 / 0) 100%)',
    parser: {
      roundTrip: 'structural-without-ids',
      roundTripNote:
        'shape 省略の単一 <length> 半径はモデル上の UnspecifiedShapeRadialGradient（shape: undefined）として復元する前提。Parser が暗黙の shape: "circle" を補完する設計を採る場合は意味的等価比較とする。',
    },
  },
  {
    // shape 省略の 2 軸 radii + 片軸 edge-offset と keyword('center') の 4 値 <position> 展開 + ColorHint
    id: 'radial-implicit-ellipse-radii-edge-offset',
    description:
      'shape省略の2軸 radii(80px 40%)と片軸 edge-offset + keyword の4値 <position> 展開 + ColorHint',
    gradient: createRadialGradient({
      id: 'radial-implicit-ellipse-radii-edge-offset',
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
    canonicalCss:
      'radial-gradient(80px 40% at right 20px top 50%, rgb(255 0 0), 35%, rgb(0 0 255))',
    parser: {
      roundTrip: 'semantic-only',
      roundTripNote:
        'Y軸の verticalKeyword("center") が CSS Values 4 の 4 値 <position> 構文（top 50%）へ展開されるため、再パース後は元モデルと構造一致しない（意味的 round-trip で検証）。',
    },
  },
  {
    // shape 省略の extent キーワード + positionValue と verticalEdgeOffset の 4 値 <position> 展開
    id: 'radial-extent-value-edge-offset',
    description:
      'shape省略・closest-side・positionValue + verticalEdgeOffset の4値 <position> 展開',
    gradient: createRadialGradient({
      id: 'radial-extent-value-edge-offset',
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
    canonicalCss:
      'radial-gradient(closest-side at left 25% bottom 12px, hsl(120 100% 40%), hsl(240 100% 50%))',
    parser: {
      roundTrip: 'semantic-only',
      roundTripNote:
        'X軸の positionValue(25%) が CSS Values 4 の 4 値 <position> 構文（left 25%）へ展開されるため、再パース後は元モデルと構造一致しない（意味的 round-trip で検証）。',
    },
  },
  {
    // repeating-radial-gradient（明示 circle・farthest-corner・両軸 edge-offset）
    id: 'repeating-radial-circle-both-edge-offsets',
    description: 'repeating-radial-gradient（circle farthest-corner・両軸 edge-offset・周期 stop）',
    gradient: createRadialGradient({
      id: 'repeating-radial-circle-both-edge-offsets',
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
    canonicalCss:
      'repeating-radial-gradient(circle farthest-corner at left 10px top 15%, rgb(255 0 0) 0%, rgb(0 0 255) 20%)',
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // repeating-radial-gradient（明示 ellipse・2 軸 radii・vw/vh 2 値 position・rem 周期 + ColorHint）
    id: 'repeating-radial-ellipse-radii-units',
    description:
      'repeating-radial-gradient（明示 ellipse・2軸 radii(50% 30px)・vw/vh 2値 position・rem 周期 + ColorHint）',
    gradient: createRadialGradient({
      id: 'repeating-radial-ellipse-radii-units',
      repeating: true,
      shape: 'ellipse',
      size: ellipseRadialRadiiSize(percentage(50), length(30, 'px')),
      position: gradientPosition(positionValue(length(10, 'vw')), positionValue(length(20, 'vh'))),
      stops: [
        createColorStop({ id: 's1', color: srgb(14, 165, 233), position: length(0, 'rem') }),
        createColorHint({ id: 'h1', position: length(1, 'rem') }),
        createColorStop({ id: 's2', color: srgb(99, 102, 241), position: length(2, 'rem') }),
      ],
    }),
    canonicalCss:
      'repeating-radial-gradient(ellipse 50% 30px at 10vw 20vh, rgb(14 165 233) 0rem, 1rem, rgb(99 102 241) 2rem)',
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
];
