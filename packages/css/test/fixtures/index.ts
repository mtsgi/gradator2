import { CONIC_GRADIENT_FIXTURES } from './conic.ts';
import { LINEAR_GRADIENT_FIXTURES } from './linear.ts';
import { RADIAL_GRADIENT_FIXTURES } from './radial.ts';
import type { GradientFixture } from './types.ts';

export * from './types.ts';
export { LINEAR_GRADIENT_FIXTURES } from './linear.ts';
export { RADIAL_GRADIENT_FIXTURES } from './radial.ts';
export { CONIC_GRADIENT_FIXTURES } from './conic.ts';

/**
 * 全 6 種（linear / radial / conic × repeating）を網羅する共通テストフィクスチャ一覧（テスト専用）。
 *
 * `@gradator/css` の公開 API（`src/index.ts`）からは再エクスポートせず、
 * Unit Test（Vitest）および E2E Test（Playwright）からのみ参照します。
 */
export const GRADIENT_FIXTURES: readonly GradientFixture[] = [
  ...LINEAR_GRADIENT_FIXTURES,
  ...RADIAL_GRADIENT_FIXTURES,
  ...CONIC_GRADIENT_FIXTURES,
];
