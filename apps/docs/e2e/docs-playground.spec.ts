import { expect, test } from '@playwright/test';

const BASE = '/gradator2/docs';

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
