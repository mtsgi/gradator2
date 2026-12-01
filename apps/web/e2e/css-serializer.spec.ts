import { serializeGradient, type SerializeGradientOptions } from '@gradator/css';
import { expect, test } from '@playwright/test';
import { GRADIENT_FIXTURES } from '../../../packages/css/test/fixtures/index.ts';

interface BrowserSupportCase {
  readonly label: string;
  readonly css: string;
}

function serializeAndAssertFixture(
  label: string,
  gradient: Parameters<typeof serializeGradient>[0],
  expectedCss: string,
  options?: SerializeGradientOptions,
): BrowserSupportCase {
  const result = serializeGradient(gradient, options);
  if (!result.ok) {
    throw new Error(`Failed to serialize case "${label}": ${JSON.stringify(result.errors)}`);
  }
  expect(result.warnings, `Unexpected warnings for "${label}"`).toEqual([]);
  expect(result.css, `Serialized CSS mismatch for "${label}"`).toBe(expectedCss);
  return { label, css: result.css };
}

/**
 * `packages/css/test/fixtures/` の全代表フィクスチャ（既定 modern 形式 + legacy 定義ケース）を
 * 実ブラウザ Chromium の `CSS.supports('background-image', css)` で検証します。
 */
test('browser CSS.supports accepts all shared gradient fixtures (modern and legacy)', async ({
  page,
}) => {
  const cases: BrowserSupportCase[] = [];

  for (const fixture of GRADIENT_FIXTURES) {
    cases.push(
      serializeAndAssertFixture(
        `${fixture.id} (modern): ${fixture.description}`,
        fixture.gradient,
        fixture.canonicalCss,
      ),
    );

    if (fixture.serializer?.legacyCss !== undefined) {
      cases.push(
        serializeAndAssertFixture(
          `${fixture.id} (legacy): ${fixture.description}`,
          fixture.gradient,
          fixture.serializer.legacyCss,
          { colorFormat: 'legacy' },
        ),
      );
    }
  }

  expect(cases.length).toBeGreaterThanOrEqual(GRADIENT_FIXTURES.length);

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
