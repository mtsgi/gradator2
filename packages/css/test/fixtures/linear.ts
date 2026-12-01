import {
  angle,
  createColorHint,
  createColorStop,
  createLinearGradient,
  hsl,
  length,
  linearAngleDirection,
  linearSideOrCornerDirection,
  percentage,
  srgb,
} from '@gradator/core';
import type { LinearGradientFixture } from './types.ts';

/**
 * `linear-gradient()` / `repeating-linear-gradient()` の代表テストフィクスチャ群。
 *
 * すべての期待 CSS は Serializer の実行結果から自動生成せず、仕様に基づく独立値として管理します。
 */
export const LINEAR_GRADIENT_FIXTURES: readonly LinearGradientFixture[] = [
  {
    // 最も基本的な 2 色構成（方向・位置ともに省略、不透明 sRGB）
    id: 'linear-basic-two-stops',
    description: '2色の単純な linear-gradient（方向省略・位置省略・sRGB不透明）',
    gradient: createLinearGradient({
      id: 'linear-basic-two-stops',
      stops: [
        createColorStop({ id: 's1', color: srgb(255, 0, 0) }),
        createColorStop({ id: 's2', color: srgb(0, 0, 255) }),
      ],
    }),
    canonicalCss: 'linear-gradient(rgb(255 0 0), rgb(0 0 255))',
    serializer: {
      declarationCss: 'background-image: linear-gradient(rgb(255 0 0), rgb(0 0 255));',
    },
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // CSS の既定方向と同値である `to bottom` もモデル上明示されていれば省略せず出力することを確認
    id: 'linear-explicit-default-to-bottom',
    description: 'CSS既定値と同値の to bottom 方向と明示 % 位置を省略せず出力する linear-gradient',
    gradient: createLinearGradient({
      id: 'linear-explicit-default-to-bottom',
      direction: linearSideOrCornerDirection('bottom'),
      stops: [
        createColorStop({ id: 's1', color: srgb(255, 87, 34), position: percentage(0) }),
        createColorStop({ id: 's2', color: srgb(33, 150, 243), position: percentage(100) }),
      ],
    }),
    canonicalCss: 'linear-gradient(to bottom, rgb(255 87 34) 0%, rgb(33 150 243) 100%)',
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // 角度(deg)・複数 stop・ColorHint・sRGB/HSL 半透明の組み合わせ（modern/legacy/declaration の代表）
    id: 'linear-angle-deg-multi-stop-hint',
    description:
      '角度(deg)・複数stop・ColorHint・sRGB/HSL半透明を含む linear-gradient（modern/legacy/declaration代表）',
    gradient: createLinearGradient({
      id: 'linear-angle-deg-multi-stop-hint',
      direction: linearAngleDirection(angle(135, 'deg')),
      stops: [
        createColorStop({ id: 's1', color: srgb(255, 87, 34, 0.8), position: percentage(0) }),
        createColorHint({ id: 'h1', position: percentage(45) }),
        createColorStop({ id: 's2', color: hsl(260, 80, 55, 0.5), position: percentage(70) }),
        createColorStop({ id: 's3', color: srgb(33, 150, 243), position: percentage(100) }),
      ],
    }),
    canonicalCss:
      'linear-gradient(135deg, rgb(255 87 34 / 0.8) 0%, 45%, hsl(260 80% 55% / 0.5) 70%, rgb(33 150 243) 100%)',
    serializer: {
      legacyCss:
        'linear-gradient(135deg, rgba(255, 87, 34, 0.8) 0%, 45%, hsla(260, 80%, 55%, 0.5) 70%, rgb(33, 150, 243) 100%)',
      declarationCss:
        'background-image: linear-gradient(135deg, rgb(255 87 34 / 0.8) 0%, 45%, hsl(260 80% 55% / 0.5) 70%, rgb(33 150 243) 100%);',
    },
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // 対角キーワードと多様な長さ単位(px/rem/em/vw)・位置省略の混在
    id: 'linear-corner-mixed-length-units',
    description: '対角キーワード(to top right)と多様な長さ単位(px/rem/em/vw)・省略位置の混在',
    gradient: createLinearGradient({
      id: 'linear-corner-mixed-length-units',
      direction: linearSideOrCornerDirection('top right'),
      stops: [
        createColorStop({ id: 's1', color: srgb(15, 23, 42) }),
        createColorStop({ id: 's2', color: srgb(59, 130, 246), position: length(24, 'px') }),
        createColorStop({ id: 's3', color: hsl(190, 90, 50), position: length(4, 'rem') }),
        createColorStop({ id: 's4', color: srgb(16, 185, 129), position: length(6, 'em') }),
        createColorStop({ id: 's5', color: srgb(248, 250, 252), position: length(50, 'vw') }),
      ],
    }),
    canonicalCss:
      'linear-gradient(to top right, rgb(15 23 42), rgb(59 130 246) 24px, hsl(190 90% 50%) 4rem, rgb(16 185 129) 6em, rgb(248 250 252) 50vw)',
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // turn 角度指定と完全透過(alpha=0)の HSL カラー（alpha=1 省略と alpha=0 明示の対比）
    id: 'linear-angle-turn-transparent-hsl',
    description: 'turn 角度指定と完全透過(alpha=0)を含む HSL カラーの linear-gradient',
    gradient: createLinearGradient({
      id: 'linear-angle-turn-transparent-hsl',
      direction: linearAngleDirection(angle(0.25, 'turn')),
      stops: [
        createColorStop({ id: 's1', color: hsl(210, 100, 50), position: percentage(0) }),
        createColorStop({ id: 's2', color: hsl(210, 100, 50, 0), position: percentage(100) }),
      ],
    }),
    canonicalCss: 'linear-gradient(0.25turn, hsl(210 100% 50%) 0%, hsl(210 100% 50% / 0) 100%)',
    serializer: {
      legacyCss: 'linear-gradient(0.25turn, hsl(210, 100%, 50%) 0%, hsla(210, 100%, 50%, 0) 100%)',
    },
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // rad 角度指定・負の位置(-10%)・100%超(120%)・ColorHint を含む代表ケース
    id: 'linear-negative-and-overflow-positions',
    description:
      'rad 角度指定・負の stop 位置(-10%)・100%超(120%)・ColorHint を含む linear-gradient',
    gradient: createLinearGradient({
      id: 'linear-negative-and-overflow-positions',
      direction: linearAngleDirection(angle(1.5, 'rad')),
      stops: [
        createColorStop({ id: 's1', color: srgb(239, 68, 68), position: percentage(-10) }),
        createColorHint({ id: 'h1', position: percentage(50) }),
        createColorStop({ id: 's2', color: srgb(245, 158, 11), position: percentage(120) }),
      ],
    }),
    canonicalCss: 'linear-gradient(1.5rad, rgb(239 68 68) -10%, 50%, rgb(245 158 11) 120%)',
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // repeating-linear-gradient によるハードストップ（同一位置の隣接 stop）固定幅ストライプ
    id: 'repeating-linear-angle-stripes',
    description:
      'repeating-linear-gradient の角度指定(45deg)・ハードストップ・px 固定周期ストライプ',
    gradient: createLinearGradient({
      id: 'repeating-linear-angle-stripes',
      repeating: true,
      direction: linearAngleDirection(angle(45, 'deg')),
      stops: [
        createColorStop({ id: 's1', color: srgb(30, 64, 175), position: length(0, 'px') }),
        createColorStop({ id: 's2', color: srgb(30, 64, 175), position: length(12, 'px') }),
        createColorStop({ id: 's3', color: srgb(191, 219, 254), position: length(12, 'px') }),
        createColorStop({ id: 's4', color: srgb(191, 219, 254), position: length(24, 'px') }),
      ],
    }),
    canonicalCss:
      'repeating-linear-gradient(45deg, rgb(30 64 175) 0px, rgb(30 64 175) 12px, rgb(191 219 254) 12px, rgb(191 219 254) 24px)',
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
  {
    // repeating-linear-gradient（対角キーワード・ColorHint・%とpx混在・半透明 sRGB/HSL・legacy確認）
    id: 'repeating-linear-corner-hint-legacy',
    description:
      'repeating-linear-gradient（to bottom right・ColorHint・%とpx混在・半透明・legacy出力確認）',
    gradient: createLinearGradient({
      id: 'repeating-linear-corner-hint-legacy',
      repeating: true,
      direction: linearSideOrCornerDirection('bottom right'),
      stops: [
        createColorStop({ id: 's1', color: srgb(255, 0, 0, 0.75), position: percentage(0) }),
        createColorHint({ id: 'h1', position: length(15, 'px') }),
        createColorStop({ id: 's2', color: hsl(200, 90, 50, 0.25), position: length(30, 'px') }),
      ],
    }),
    canonicalCss:
      'repeating-linear-gradient(to bottom right, rgb(255 0 0 / 0.75) 0%, 15px, hsl(200 90% 50% / 0.25) 30px)',
    serializer: {
      legacyCss:
        'repeating-linear-gradient(to bottom right, rgba(255, 0, 0, 0.75) 0%, 15px, hsla(200, 90%, 50%, 0.25) 30px)',
    },
    parser: {
      roundTrip: 'structural-without-ids',
    },
  },
];
