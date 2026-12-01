import {
  angle,
  createColorHint,
  createColorStop,
  createConicGradient,
  gradientPosition,
  horizontalEdgeOffset,
  horizontalKeyword,
  hsl,
  length,
  percentage,
  positionValue,
  srgb,
  verticalKeyword,
} from '@gradator/core';
import type { ConicGradientFixture } from './types.ts';

/**
 * `conic-gradient()` / `repeating-conic-gradient()` の代表テストフィクスチャ群。
 *
 * `deg` / `rad` / `grad` / `turn` / `%` の角度・割合単位と `from <angle>` / `at <position>` の
 * 省略・明示パターンを網羅します。
 */
export const CONIC_GRADIENT_FIXTURES: readonly ConicGradientFixture[] = [
  {
    // from 角度・at 位置ともに省略した基本の conic-gradient（deg / % / turn 混在）
    id: 'conic-omitted-geometry-basic',
    description: 'from角度・at位置を省略した基本的な conic-gradient（deg/%/turn stop）',
    gradient: createConicGradient({
      id: 'conic-omitted-geometry-basic',
      stops: [
        createColorStop({ id: 'c1', color: hsl(0, 100, 50), position: angle(0, 'deg') }),
        createColorStop({ id: 'c2', color: hsl(120, 100, 50), position: percentage(50) }),
        createColorStop({ id: 'c3', color: hsl(240, 100, 50), position: angle(1, 'turn') }),
      ],
    }),
    canonicalCss:
      'conic-gradient(hsl(0 100% 50%) 0deg, hsl(120 100% 50%) 50%, hsl(240 100% 50%) 1turn)',
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // CSS 既定値と同値の from 0deg at center center も明示されていれば省略しない
    id: 'conic-explicit-defaults',
    description: 'CSS既定値と同値の from 0deg at center center を明示した conic-gradient',
    gradient: createConicGradient({
      id: 'conic-explicit-defaults',
      angle: angle(0, 'deg'),
      position: gradientPosition(horizontalKeyword('center'), verticalKeyword('center')),
      stops: [
        createColorStop({ id: 'c1', color: srgb(255, 0, 0) }),
        createColorStop({ id: 'c2', color: srgb(0, 0, 255) }),
      ],
    }),
    canonicalCss: 'conic-gradient(from 0deg at center center, rgb(255 0 0), rgb(0 0 255))',
    serializer: {
      declarationCss:
        'background-image: conic-gradient(from 0deg at center center, rgb(255 0 0), rgb(0 0 255));',
    },
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // from 0.25turn + 片軸 edge-offset と keyword('bottom') の 4 値 <position> 展開 + ColorHint + 半透明
    id: 'conic-from-turn-edge-offset-hint',
    description:
      'from 0.25turn・4値 <position> 展開(edge-offset + keyword)・ColorHint・sRGB/HSL半透明の conic-gradient',
    gradient: createConicGradient({
      id: 'conic-from-turn-edge-offset-hint',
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
    canonicalCss:
      'conic-gradient(from 0.25turn at right 16px bottom 0%, hsl(0 100% 50%) 0deg, 90deg, hsl(180 100% 50% / 0.6) 50%, rgb(255 0 0) 1turn)',
    serializer: {
      legacyCss:
        'conic-gradient(from 0.25turn at right 16px bottom 0%, hsl(0, 100%, 50%) 0deg, 90deg, hsla(180, 100%, 50%, 0.6) 50%, rgb(255, 0, 0) 1turn)',
    },
    parser: {
      roundTrip: 'semantic-only',
      roundTripNote:
        'Y軸の verticalKeyword("bottom") が CSS Values 4 の 4 値 <position> 構文（bottom 0%）へ展開されるため、再パース後は元モデルと構造一致しない（意味的 round-trip で検証）。',
    },
  },
  {
    // from 角度を省略し at 25% 75% のみを指定した複数 stop（4色）の conic-gradient
    id: 'conic-position-only-multi-stop',
    description: 'from角度を省略し at 25% 75% のみを指定した複数 stop(4色) の conic-gradient',
    gradient: createConicGradient({
      id: 'conic-position-only-multi-stop',
      position: gradientPosition(positionValue(percentage(25)), positionValue(percentage(75))),
      stops: [
        createColorStop({ id: 'c1', color: srgb(239, 68, 68), position: percentage(0) }),
        createColorStop({ id: 'c2', color: srgb(234, 179, 8), position: percentage(33) }),
        createColorStop({ id: 'c3', color: srgb(34, 197, 94), position: percentage(66) }),
        createColorStop({ id: 'c4', color: srgb(59, 130, 246), position: percentage(100) }),
      ],
    }),
    canonicalCss:
      'conic-gradient(at 25% 75%, rgb(239 68 68) 0%, rgb(234 179 8) 33%, rgb(34 197 94) 66%, rgb(59 130 246) 100%)',
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // repeating-conic-gradient（from 45deg at center center・grad/rad 単位・sRGB/HSL半透明・legacy確認）
    id: 'repeating-conic-deg-grad-rad-legacy',
    description:
      'repeating-conic-gradient（from 45deg at center center・grad/rad単位・sRGB/HSL半透明・legacy出力確認）',
    gradient: createConicGradient({
      id: 'repeating-conic-deg-grad-rad-legacy',
      repeating: true,
      angle: angle(45, 'deg'),
      position: gradientPosition(horizontalKeyword('center'), verticalKeyword('center')),
      stops: [
        createColorStop({ id: 'c1', color: srgb(255, 0, 0, 0.9), position: angle(0, 'grad') }),
        createColorStop({ id: 'c2', color: hsl(240, 100, 50, 0.4), position: angle(0.5, 'rad') }),
      ],
    }),
    canonicalCss:
      'repeating-conic-gradient(from 45deg at center center, rgb(255 0 0 / 0.9) 0grad, hsl(240 100% 50% / 0.4) 0.5rad)',
    serializer: {
      legacyCss:
        'repeating-conic-gradient(from 45deg at center center, rgba(255, 0, 0, 0.9) 0grad, hsla(240, 100%, 50%, 0.4) 0.5rad)',
    },
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // repeating-conic-gradient（ジオメトリ省略・turn 単位・ColorHint・周期 stop）
    id: 'repeating-conic-omitted-prelude-turn-hint',
    description: 'repeating-conic-gradient（ジオメトリ省略・turn単位・ColorHint・周期 stop）',
    gradient: createConicGradient({
      id: 'repeating-conic-omitted-prelude-turn-hint',
      repeating: true,
      stops: [
        createColorStop({ id: 'c1', color: srgb(15, 23, 42), position: angle(0, 'turn') }),
        createColorHint({ id: 'h1', position: angle(0.125, 'turn') }),
        createColorStop({ id: 'c2', color: srgb(226, 232, 240), position: angle(0.25, 'turn') }),
      ],
    }),
    canonicalCss:
      'repeating-conic-gradient(rgb(15 23 42) 0turn, 0.125turn, rgb(226 232 240) 0.25turn)',
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
];
