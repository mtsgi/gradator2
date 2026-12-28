import { expect, test } from '@playwright/test';
import type { GradatorBuildInfo } from '../../../scripts/lib/build-info-types.ts';
import { formatShortCommitTag } from '../../../scripts/lib/build-info-types.ts';
import { resolveSiteConfig } from '../../../scripts/lib/site-config.ts';

const SITE = resolveSiteConfig({ mode: 'pages', env: process.env });
const BASE_PATH = SITE.basePath;
const DOCS_BASE_PATH = SITE.docsBasePath;

test.describe(`GitHub Pages integrated Editor artifact (${BASE_PATH})`, () => {
  test('@root-compat loads all JS, CSS, and SVG assets cleanly under the subpath with zero errors or 404s', async ({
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

    if (BASE_PATH !== '/') {
      const noTrailing = BASE_PATH.slice(0, -1);
      const redirectResponse = await request.get(noTrailing, { maxRedirects: 0 });
      expect(redirectResponse.status()).toBe(301);
      expect(redirectResponse.headers()['location']).toBe(BASE_PATH);

      const outsideResponse = await request.get('/favicon.svg');
      expect(outsideResponse.status()).toBe(404);
    }

    const entryResponse = await page.goto(BASE_PATH, { waitUntil: 'networkidle' });
    expect(entryResponse?.status()).toBe(200);
    await expect(page).toHaveURL(new RegExp(`${BASE_PATH.replaceAll('/', '\\/')}$`));

    await expect(page.getByRole('heading', { name: 'Gradator 2' })).toBeVisible();
    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bodyBg).toBe('rgb(23, 25, 30)');

    expect(pageErrors, `Unexpected page errors: ${pageErrors.join('; ')}`).toEqual([]);
    expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(failedRequests, `Unexpected failed requests: ${failedRequests.join('; ')}`).toEqual([]);

    const errorResponses = responses.filter((item) => item.status >= 400);
    expect(
      errorResponses,
      `Unexpected HTTP error responses: ${JSON.stringify(errorResponses)}`,
    ).toEqual([]);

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

    await page.getByTestId('angle-preset-90').click();
    await expect(cssOutput).toHaveText(
      'background-image: linear-gradient(90deg, rgb(56 189 248) 0%, rgb(139 92 246) 100%);',
    );

    await page.getByTestId('track-add-stop').click();
    const expectedCss =
      'background-image: linear-gradient(90deg, rgb(56 189 248) 0%, rgb(56 189 248) 50%, rgb(139 92 246) 100%);';
    await expect(cssOutput).toHaveText(expectedCss);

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

    await page.getByTestId('kind-btn-radial').click();
    await expect(page.getByTestId('radial-canvas-guide')).toBeVisible();
    await expect(cssOutput).toHaveText(
      'background-image: radial-gradient(ellipse farthest-corner at 50% 50%, rgb(56 189 248) 0%, rgb(56 189 248) 50%, rgb(139 92 246) 100%);',
    );

    await page.getByTestId('kind-btn-conic').click();
    await expect(page.getByTestId('conic-canvas-guide')).toBeVisible();
    await expect(cssOutput).toHaveText(
      'background-image: conic-gradient(from 0deg at 50% 50%, rgb(56 189 248) 0%, rgb(56 189 248) 50%, rgb(139 92 246) 100%);',
    );
  });

  test('@root-compat provides Docs button and Help menu opening in new tabs while preserving unsaved editor state', async ({
    page,
    context,
    request,
  }) => {
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto(BASE_PATH, { waitUntil: 'networkidle' });

    // Edit gradient so we have unsaved state in the Editor tab
    await page.getByTestId('angle-preset-90').click();
    const expectedEditedCss =
      'background-image: linear-gradient(90deg, rgb(56 189 248) 0%, rgb(139 92 246) 100%);';
    await expect(page.getByTestId('gradient-css')).toHaveText(expectedEditedCss);

    // Direct Docs button points to integrated Docs under BASE_PATH and opens in new tab
    const docsBtn = page.getByTestId('header-docs-link');
    await expect(docsBtn).toBeVisible();
    await expect(docsBtn).toHaveAttribute('href', DOCS_BASE_PATH);
    await expect(docsBtn).toHaveAttribute('target', '_blank');
    await expect(docsBtn).toHaveAttribute('rel', 'noopener noreferrer');

    // Open Help menu via keyboard and verify all 5 menu links + build info
    const helpTrigger = page.getByTestId('header-help-trigger');
    await helpTrigger.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('header-help-menu')).toBeVisible();

    const expectedMenuLinks: readonly { readonly testId: string; readonly href: string }[] = [
      { testId: 'help-menu-docs', href: DOCS_BASE_PATH },
      { testId: 'help-menu-editor-guide', href: `${DOCS_BASE_PATH}editor-guide/` },
      { testId: 'help-menu-api-reference', href: `${DOCS_BASE_PATH}api-reference/` },
      { testId: 'help-menu-playground', href: `${DOCS_BASE_PATH}playground/` },
      { testId: 'help-menu-github', href: SITE.githubRepoUrl },
    ];
    for (const item of expectedMenuLinks) {
      const link = page.getByTestId(item.testId);
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', item.href);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }

    // Verify build info in Help menu & Footer matches dist-pages/build-info.json
    const buildInfoRes = await request.get(`${BASE_PATH}build-info.json`);
    expect(buildInfoRes.status()).toBe(200);
    const buildInfo = (await buildInfoRes.json()) as GradatorBuildInfo;
    const shortTag = formatShortCommitTag(buildInfo);

    await expect(page.getByTestId('help-menu-commit-link')).toHaveAttribute(
      'href',
      buildInfo.commitUrl,
    );
    await expect(page.getByTestId('help-menu-commit-link')).toContainText(shortTag);
    await expect(page.getByTestId('editor-footer-commit-link')).toHaveAttribute(
      'href',
      buildInfo.commitUrl,
    );
    await expect(page.getByTestId('editor-footer-commit-link')).toContainText(shortTag);
    await expect(page.getByTestId('editor-footer-versions')).toContainText(
      `@gradator/core@${buildInfo.packages.core}`,
    );

    // Escape closes Help menu and returns focus to trigger
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('header-help-menu')).toHaveCount(0);
    await expect(helpTrigger).toBeFocused();

    // Clicking Docs opens Docs in a new tab while keeping Editor's unsaved edit intact
    const [docsTab] = await Promise.all([context.waitForEvent('page'), docsBtn.click()]);
    await docsTab.waitForLoadState('networkidle');
    await expect(docsTab.locator('h1')).toContainText('Gradator 2 ドキュメント');
    await docsTab.close();

    // Editor state remained completely intact
    await expect(page.getByTestId('gradient-css')).toHaveText(expectedEditedCss);
  });

  test('@root-compat renders compact icon-focused header on Mobile (375px) with zero horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(BASE_PATH, { waitUntil: 'networkidle' });

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    await expect(page.getByTestId('header-docs-link')).toBeVisible();
    await expect(page.getByTestId('header-help-trigger')).toBeVisible();

    await page.getByTestId('header-help-trigger').click();
    await expect(page.getByTestId('header-help-menu')).toBeVisible();

    const menuBox = await page.getByTestId('header-help-menu').boundingBox();
    expect(menuBox).not.toBeNull();
    if (menuBox) {
      expect(menuBox.x).toBeGreaterThanOrEqual(0);
      expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(375);
    }

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('header-help-menu')).toHaveCount(0);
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

    await page.getByTestId('angle-preset-90').click();
    await page.getByTestId('preset-save-new-btn').click();
    await page.getByTestId('preset-name-input').fill('Pages Subpath Preset');
    await page.getByTestId('preset-name-submit').click();
    await expect(page.getByTestId('preset-user-list')).toContainText('Pages Subpath Preset');

    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('preset-catalog-tab-user').click();
    await expect(page.getByTestId('preset-user-list')).toContainText('Pages Subpath Preset');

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
