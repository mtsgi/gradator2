import { expect, test } from '@playwright/test';
import { DEFAULT_PAGES_BASE_PATH, resolveBasePath } from '../src/lib/base-path.ts';

const BASE_PATH = resolveBasePath(process.env.GRADATOR_BASE_PATH, DEFAULT_PAGES_BASE_PATH);

test.describe(`GitHub Pages production artifact (${BASE_PATH})`, () => {
  test('loads all JS, CSS, and SVG assets cleanly under the subpath with zero errors or 404s', async ({
    page,
    request,
  }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    const failedRequests: string[] = [];
    const responses: {
      readonly url: string;
      readonly status: number;
      readonly contentType: string;
    }[] = [];

    page.on('pageerror', (error) => {
      pageErrors.push(error.message);
    });
    page.on('console', (message) => {
      if (message.type() === 'error') {
        consoleErrors.push(message.text());
      }
    });
    page.on('requestfailed', (failedRequest) => {
      failedRequests.push(
        `${failedRequest.url()} (${failedRequest.failure()?.errorText ?? 'unknown'})`,
      );
    });
    page.on('response', (response) => {
      responses.push({
        url: response.url(),
        status: response.status(),
        contentType: response.headers()['content-type'] ?? '',
      });
    });

    // When deployed under a subpath, accessing `/gradator2` without trailing slash must redirect to `/gradator2/`.
    if (BASE_PATH !== '/') {
      const noTrailing = BASE_PATH.slice(0, -1);
      const redirectResponse = await request.get(noTrailing, { maxRedirects: 0 });
      expect(redirectResponse.status()).toBe(301);
      expect(redirectResponse.headers()['location']).toBe(BASE_PATH);

      // Requests outside the subpath must strictly 404 (validates no root-level leakage).
      const outsideResponse = await request.get('/favicon.svg');
      expect(outsideResponse.status()).toBe(404);
    }

    const entryResponse = await page.goto(BASE_PATH, { waitUntil: 'networkidle' });
    expect(entryResponse?.status()).toBe(200);
    await expect(page).toHaveURL(new RegExp(`${BASE_PATH.replaceAll('/', '\\/')}$`));

    // Verify rendered editor root and applied production styles
    await expect(page.getByRole('heading', { name: 'Gradator 2' })).toBeVisible();
    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bodyBg).toBe('rgb(23, 25, 30)');

    // Verify zero failed/4xx/5xx responses and zero runtime console/page errors
    expect(pageErrors, `Unexpected page errors: ${pageErrors.join('; ')}`).toEqual([]);
    expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(failedRequests, `Unexpected failed requests: ${failedRequests.join('; ')}`).toEqual([]);

    const errorResponses = responses.filter((item) => item.status >= 400);
    expect(
      errorResponses,
      `Unexpected HTTP error responses: ${JSON.stringify(errorResponses)}`,
    ).toEqual([]);

    // Verify JS and CSS assets loaded from `${BASE_PATH}assets/...` with HTTP 200
    const jsResponses = responses.filter(
      (item) =>
        new URL(item.url).pathname.startsWith(`${BASE_PATH}assets/`) && item.url.endsWith('.js'),
    );
    const cssResponses = responses.filter(
      (item) =>
        new URL(item.url).pathname.startsWith(`${BASE_PATH}assets/`) && item.url.endsWith('.css'),
    );
    expect(jsResponses.length).toBeGreaterThan(0);
    expect(cssResponses.length).toBeGreaterThan(0);
    for (const asset of [...jsResponses, ...cssResponses]) {
      expect(asset.status).toBe(200);
    }

    // Verify SVG favicon link resolves under BASE_PATH and returns valid SVG image
    const iconHref = await page.locator('link[rel="icon"]').getAttribute('href');
    expect(iconHref).toBe(`${BASE_PATH}favicon.svg`);
    const iconResponse = await request.get(`${BASE_PATH}favicon.svg`);
    expect(iconResponse.status()).toBe(200);
    expect(iconResponse.headers()['content-type']).toContain('image/svg+xml');
    expect(await iconResponse.text()).toContain('<svg');
  });

  test('supports basic editor operations and Copy CSS on the production build', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto(BASE_PATH, { waitUntil: 'networkidle' });

    const cssOutput = page.getByTestId('gradient-css');
    await expect(cssOutput).toHaveText(
      'background-image: linear-gradient(135deg, rgb(56 189 248) 0%, rgb(139 92 246) 100%);',
    );
    await expect(page.getByTestId('gradient-preview')).toHaveCSS(
      'background-image',
      /linear-gradient\(135deg,/,
    );

    // Basic editor operations: change angle preset and add a color stop
    await page.getByTestId('angle-preset-90').click();
    await expect(cssOutput).toHaveText(
      'background-image: linear-gradient(90deg, rgb(56 189 248) 0%, rgb(139 92 246) 100%);',
    );

    await page.getByTestId('track-add-stop').click();
    const expectedCss =
      'background-image: linear-gradient(90deg, rgb(56 189 248) 0%, rgb(56 189 248) 50%, rgb(139 92 246) 100%);';
    await expect(cssOutput).toHaveText(expectedCss);
    await expect(page.getByTestId('gradient-preview')).toHaveCSS(
      'background-image',
      /linear-gradient\(90deg,/,
    );

    // Copy CSS button copies the exact serialized declaration via Clipboard API
    await page.evaluate(() => {
      let copied = '';
      Object.defineProperty(window, '__pagesCopiedCss', {
        get: () => copied,
        configurable: true,
      });
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text: string) => {
            copied = text;
          },
        },
        configurable: true,
      });
    });

    await page.getByTestId('panel-copy-css').click();
    await expect(page.getByTestId('copy-feedback')).toContainText('コピーしました');
    const copiedText = await page.evaluate(
      () => (window as unknown as { __pagesCopiedCss: string }).__pagesCopiedCss,
    );
    expect(copiedText).toBe(expectedCss);

    // Switch to Radial on production subpath build and verify serialized CSS + real CSS preview
    await page.getByTestId('kind-btn-radial').click();
    await expect(page.getByTestId('kind-btn-radial')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('radial-canvas-guide')).toBeVisible();
    await expect(cssOutput).toHaveText(
      'background-image: radial-gradient(ellipse farthest-corner at 50% 50%, rgb(56 189 248) 0%, rgb(56 189 248) 50%, rgb(139 92 246) 100%);',
    );
    await expect(page.getByTestId('gradient-preview')).toHaveCSS(
      'background-image',
      /radial-gradient\(/,
    );

    // Switch to Conic on production subpath build and verify serialized CSS + real CSS preview
    await page.getByTestId('kind-btn-conic').click();
    await expect(page.getByTestId('kind-btn-conic')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('conic-canvas-guide')).toBeVisible();
    await expect(cssOutput).toHaveText(
      'background-image: conic-gradient(from 0deg at 50% 50%, rgb(56 189 248) 0%, rgb(56 189 248) 50%, rgb(139 92 246) 100%);',
    );
    await expect(page.getByTestId('gradient-preview')).toHaveCSS(
      'background-image',
      /conic-gradient\(/,
    );
  });

  test('ignores ?harness=ui-foundation in production and renders the normal editor', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const failedResponses: number[] = [];

    page.on('pageerror', (error) => {
      pageErrors.push(error.message);
    });
    page.on('response', (response) => {
      if (response.status() >= 400) {
        failedResponses.push(response.status());
      }
    });

    await page.goto(`${BASE_PATH}?harness=ui-foundation`, { waitUntil: 'networkidle' });

    // Normal production editor mounts; DEV-only UI Foundation Harness never appears
    await expect(page.getByRole('heading', { name: 'Gradator 2' })).toBeVisible();
    await expect(page.getByTestId('kind-btn-linear')).toBeVisible();
    await expect(page.getByTestId('gradient-preview')).toBeVisible();
    await expect(page.getByTestId('commit-count')).toHaveCount(0);
    await expect(page.getByTestId('disabled-check-section')).toHaveCount(0);

    expect(pageErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test('supports preset save/reload persistence and CSS import under the production subpath', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(BASE_PATH, { waitUntil: 'networkidle' });

    // Save a preset under subpath and verify persistence after reload
    await page.getByTestId('angle-preset-90').click();
    await page.getByTestId('preset-save-new-btn').click();
    await page.getByTestId('preset-name-input').fill('Pages Subpath Preset');
    await page.getByTestId('preset-name-submit').click();
    await expect(page.getByTestId('preset-user-list')).toContainText('Pages Subpath Preset');

    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('preset-catalog-tab-user').click();
    await expect(page.getByTestId('preset-user-list')).toContainText('Pages Subpath Preset');

    // Import CSS via CSS Import dialog on subpath
    await page.getByTestId('preset-open-css-import').click();
    await page
      .getByTestId('css-import-textarea')
      .fill('conic-gradient(from 45deg at 50% 50%, #38bdf8 0%, #8b5cf6 100%)');
    await page.getByTestId('css-import-open-editor').click();
    await expect(page.getByTestId('gradient-css')).toContainText(
      'conic-gradient(from 45deg at 50% 50%,',
    );
  });
});
