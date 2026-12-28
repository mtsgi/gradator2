import { expect, test } from '@playwright/test';
import { resolveSiteConfig } from '../../../scripts/lib/site-config.ts';

const SITE = resolveSiteConfig({ mode: 'docs', env: process.env });
const BASE = SITE.docsBaseNoTrailing;

test.describe('Gradator 2 Docs Playground E2E', () => {
  test('converts CSS to Gradient JSON across 6 gradient kinds, warnings, and unsupported errors', async ({
    page,
  }) => {
    await page.goto(`${BASE}/playground`);
    await expect(page.getByTestId('gradient-playground')).toBeVisible();

    // Default linear sample renders valid preview and CSS/JSON output
    await expect(page.getByTestId('pg-status-badge')).toContainText('有効');
    await expect(page.getByTestId('pg-preview-box')).toBeVisible();
    await expect(page.getByTestId('pg-css-output')).toContainText('linear-gradient(135deg');
    await expect(page.getByTestId('pg-json-output')).toContainText('"kind": "linear"');

    // Switch through radial, conic, repeating linear/radial/conic, and declaration presets
    const checks: readonly { readonly id: string; readonly expectedCss: string }[] = [
      { id: 'radial-spotlight', expectedCss: 'radial-gradient(' },
      { id: 'conic-spectrum', expectedCss: 'conic-gradient(' },
      { id: 'repeating-linear', expectedCss: 'repeating-linear-gradient(' },
      { id: 'repeating-radial', expectedCss: 'repeating-radial-gradient(' },
      { id: 'repeating-conic', expectedCss: 'repeating-conic-gradient(' },
      { id: 'css-declaration', expectedCss: 'linear-gradient(90deg' },
    ];

    for (const check of checks) {
      await page.getByTestId('pg-sample-select').selectOption(check.id);
      await expect(page.getByTestId('pg-status-badge')).toContainText('有効');
      await expect(page.getByTestId('pg-css-output')).toContainText(check.expectedCss);
      await expect(page.getByTestId('pg-preview-box')).toBeVisible();
    }

    // Declaration sample displays metadata without storing it in Gradient JSON
    await expect(page.getByTestId('pg-decl-meta')).toContainText('--surface-accent');
    await expect(page.getByTestId('pg-decl-meta')).toContainText('!important');

    // Warning sample succeeds with warnings displayed
    await page.getByTestId('pg-sample-select').selectOption('warnings-demo');
    await expect(page.getByTestId('pg-status-badge')).toContainText('有効');
    await expect(page.getByTestId('pg-diagnostics')).toContainText('COLOR_CHANNEL_CLAMPED');
    await expect(page.getByTestId('pg-diagnostics')).toContainText('UNNORMALIZED_ANGLE');

    // Unsupported syntax sample fails safely and clears live preview
    await page.getByTestId('pg-sample-select').selectOption('unsupported-demo');
    await expect(page.getByTestId('pg-status-badge')).toContainText('エラー');
    await expect(page.getByTestId('pg-preview-empty')).toBeVisible();
    await expect(page.getByTestId('pg-diagnostics')).toContainText('UNSUPPORTED_SYNTAX');

    // Reset restores valid default sample
    await page.getByTestId('pg-reset-btn').click();
    await expect(page.getByTestId('pg-status-badge')).toContainText('有効');
    await expect(page.getByTestId('pg-css-output')).toContainText('linear-gradient(135deg');
  });

  test('validates JSON input, invalidates stale results on error, and copies output in English Playground', async ({
    page,
  }) => {
    await page.goto(`${BASE}/en/playground`);
    await expect(page.getByTestId('pg-status-badge')).toContainText('Valid');

    // Switch to JSON -> CSS tab and edit model JSON
    await page.getByTestId('pg-send-to-json').click();
    await expect(page.getByTestId('pg-json-input')).toBeVisible();

    await page.getByTestId('pg-color-format').selectOption('legacy');
    await page.getByTestId('pg-as-declaration').check();
    await expect(page.getByTestId('pg-css-output')).toContainText(
      'background-image: linear-gradient(',
    );

    // Entering malformed JSON immediately invalidates stale preview and CSS output
    await page.getByTestId('pg-json-input').fill('{ invalid');
    await expect(page.getByTestId('pg-status-badge')).toContainText('Error');
    await expect(page.getByTestId('pg-preview-empty')).toBeVisible();
    await expect(page.getByTestId('pg-css-output')).toHaveText('—');
    await expect(page.getByTestId('pg-diagnostics')).toContainText('JSON_SYNTAX_ERROR');

    // Entering structurally invalid Gradient JSON reports Core error code
    await page.getByTestId('pg-json-input').fill(
      JSON.stringify({
        id: 'bad',
        kind: 'linear',
        repeating: false,
        stops: [{ id: 's1', kind: 'color', color: { space: 'srgb', r: 0, g: 0, b: 0, alpha: 1 } }],
      }),
    );
    await expect(page.getByTestId('pg-diagnostics')).toContainText('INSUFFICIENT_COLOR_STOPS');
    await expect(page.getByTestId('pg-preview-empty')).toBeVisible();

    // Reset and copy CSS
    await page.getByTestId('pg-reset-btn').click();
    await expect(page.getByTestId('pg-status-badge')).toContainText('Valid');
    await page.getByTestId('pg-copy-css').click();
    await expect(page.getByTestId('pg-copy-feedback')).toBeVisible();
  });

  test('auto-detects commented functions/declarations and keeps preview/output/copy consistent on serializer errors', async ({
    page,
  }) => {
    await page.goto(`${BASE}/playground`);
    await page.getByTestId('pg-parse-mode').selectOption('auto');

    // Gradient function preceded by CSS comment containing colon
    await page
      .getByTestId('pg-css-input')
      .fill('/* note: brand */ linear-gradient(135deg, #38bdf8 0%, #ec4899 100%)');
    await expect(page.getByTestId('pg-status-badge')).toContainText('有効');
    await expect(page.getByTestId('pg-preview-box')).toBeVisible();

    // CSS declaration preceded by CSS comment containing parentheses
    await page
      .getByTestId('pg-css-input')
      .fill(
        '/* (hero) */ --hero-bg /* (v2) */ : linear-gradient(90deg, #38bdf8 0%, #ec4899 100%);',
      );
    await expect(page.getByTestId('pg-status-badge')).toContainText('有効');
    await expect(page.getByTestId('pg-decl-meta')).toContainText('--hero-bg');

    // Invalid declaration property triggers serializer error and clears preview/output/copy consistently
    await page.getByTestId('pg-as-declaration').check();
    await page.getByTestId('pg-property-input').fill('bad property!');
    await expect(page.getByTestId('pg-status-badge')).toContainText('エラー');
    await expect(page.getByTestId('pg-preview-empty')).toBeVisible();
    await expect(page.getByTestId('pg-css-output')).toHaveText('—');
    await expect(page.getByTestId('pg-json-output')).toHaveText('—');
    await expect(page.getByTestId('pg-copy-css')).toBeDisabled();
    await expect(page.getByTestId('pg-copy-json')).toBeDisabled();
    await expect(page.getByTestId('pg-diagnostics')).toContainText('INVALID_SERIALIZE_OPTION');
  });

  test('reports copy failure instead of false success when clipboard is unavailable', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: undefined,
        configurable: true,
      });
      document.execCommand = () => false;
    });

    await page.goto(`${BASE}/playground`);
    await expect(page.getByTestId('pg-status-badge')).toContainText('有効');
    await page.getByTestId('pg-copy-css').click();
    const feedback = page.getByTestId('pg-copy-feedback');
    await expect(feedback).toBeVisible();
    await expect(feedback).toHaveAttribute('data-copy-status', 'error');
    await expect(feedback).toContainText('コピーに失敗しました');

    // Also verify GradientParamDemo does not falsely report success when clipboard fails
    await page.goto(`${BASE}/`);
    const demo = page.getByTestId('param-demo-linear');
    const copyBtn = demo.getByTestId('param-demo-copy-btn');
    await expect(copyBtn).toBeVisible();
    await copyBtn.click();
    await expect(copyBtn).toHaveAttribute('data-copy-state', 'failed');
    await expect(copyBtn).not.toContainText('コピー済み');
    await expect(demo.getByTestId('param-demo-copy-error')).toBeVisible();
  });

  test('renders Playground cleanly on Mobile (375px) without horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${BASE}/playground`);
    await expect(page.getByTestId('gradient-playground')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
