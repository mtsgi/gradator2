import { expect, test } from '@playwright/test';
import {
  formatShortCommitTag,
  type GradatorBuildInfo,
} from '../../../scripts/lib/build-info-types.ts';
import { resolveSiteConfig } from '../../../scripts/lib/site-config.ts';
import { EXPECTED_DOCS_ROUTE_SLUGS } from '../../../scripts/verify-pages-artifact.ts';

const SITE = resolveSiteConfig({ mode: 'pages', env: process.env });
const BASE_PATH = SITE.basePath;
const DOCS_BASE = SITE.docsBaseNoTrailing;
const DOCS_BASE_SLASH = SITE.docsBasePath;

test.describe(`GitHub Pages integrated Docs, AI artifacts, build-info, and 404 (${BASE_PATH})`, () => {
  test('serves all 38 JA + EN Docs routes with HTTP 200 and matching lang attributes', async ({
    request,
  }) => {
    for (const slug of EXPECTED_DOCS_ROUTE_SLUGS) {
      const jaPath = slug === '' ? DOCS_BASE_SLASH : `${DOCS_BASE_SLASH}${slug}/`;
      const enPath = slug === '' ? `${DOCS_BASE_SLASH}en/` : `${DOCS_BASE_SLASH}en/${slug}/`;

      const jaRes = await request.get(jaPath);
      expect(jaRes.status(), `Expected 200 for JA route ${jaPath}`).toBe(200);
      const jaBody = await jaRes.text();
      expect(jaBody).toContain('lang="ja"');
      expect(jaBody).toContain('<h1');

      const enRes = await request.get(enPath);
      expect(enRes.status(), `Expected 200 for EN route ${enPath}`).toBe(200);
      const enBody = await enRes.text();
      expect(enBody).toContain('lang="en"');
      expect(enBody).toContain('<h1');
    }
  });

  test('@root-compat supports Docs deep URLs, JA/EN switcher, search, Playground, Editor links, and build-info UI consistency', async ({
    page,
    request,
  }) => {
    const buildInfoRes = await request.get(`${BASE_PATH}build-info.json`);
    expect(buildInfoRes.status()).toBe(200);
    const buildInfo = (await buildInfoRes.json()) as GradatorBuildInfo;
    const shortTag = formatShortCommitTag(buildInfo);

    // 1. Docs JA home: verify Editor CTA, hero commit pill, and footer commit link
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    await page.goto(DOCS_BASE_SLASH, { waitUntil: 'networkidle' });
    await expect(page.locator('h1')).toContainText('Gradator 2 ドキュメント');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');

    // Editor cross-links derived from shared URL config
    const headerEditorCta = page.locator(`header a[href="${SITE.editorUrl}"]`).first();
    await expect(headerEditorCta).toBeVisible();
    const contentEditorLink = page.getByTestId('docs-editor-link').first();
    await expect(contentEditorLink).toHaveAttribute('href', SITE.editorUrl);

    // Build info consistency across hero pill, banner, and footer commit link
    await expect(page.getByTestId('docs-hero-commit-link')).toHaveAttribute(
      'href',
      buildInfo.commitUrl,
    );
    await expect(page.getByTestId('docs-hero-commit-link')).toContainText(shortTag);
    const footerCommitLink = page.locator(`footer a[href="${buildInfo.commitUrl}"]`).first();
    await expect(footerCommitLink).toBeVisible();
    await expect(footerCommitLink).toContainText(shortTag);

    // 2. Language switcher JA -> EN on deep route
    await page.goto(`${DOCS_BASE_SLASH}getting-started/`, { waitUntil: 'networkidle' });
    const jaSwitcher = page.locator('header summary').filter({ hasText: '日本語' }).first();
    await jaSwitcher.click();
    const enLink = page.locator(`header a[href*="${DOCS_BASE}/en/getting-started"]`).first();
    await enLink.click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('h1')).toContainText('Getting Started');

    // 3. Japanese & English search
    await page.goto(DOCS_BASE_SLASH, { waitUntil: 'networkidle' });
    await page.locator('button[aria-label*="検索"], button[aria-label*="Search"]').first().click();
    await page
      .locator('input[type="search"], input[placeholder*="検索"], input[placeholder*="Search"]')
      .first()
      .fill('プリセット');
    await expect(page.locator('a[href*="/editor-guide/presets-and-import"]').first()).toBeVisible();

    await page.goto(`${DOCS_BASE_SLASH}en/`, { waitUntil: 'networkidle' });
    await page.locator('button[aria-label*="Search"], button[aria-label*="検索"]').first().click();
    await page
      .locator('input[type="search"], input[placeholder*="Search"]')
      .first()
      .fill('validateGradient');
    await expect(
      page
        .locator('a[href*="/en/"]')
        .filter({ hasText: /Validation|API|Immutability/i })
        .first(),
    ).toBeVisible();

    // 4. Playground inside integrated dist-pages
    await page.goto(`${DOCS_BASE_SLASH}playground/`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('gradient-playground')).toBeVisible();
    await expect(page.getByTestId('pg-status-badge')).toContainText('有効');
    await page.getByTestId('pg-sample-select').selectOption('conic-spectrum');
    await expect(page.getByTestId('pg-css-output')).toContainText('conic-gradient(');

    // 5. API Reference heading ID uniqueness
    for (const apiPath of [
      `${DOCS_BASE_SLASH}api-reference/core/`,
      `${DOCS_BASE_SLASH}api-reference/css/`,
    ]) {
      await page.goto(apiPath, { waitUntil: 'networkidle' });
      const duplicates = await page.evaluate(() => {
        const ids = [...document.querySelectorAll('article [id]')].map((el) => el.id);
        const seen = new Set<string>();
        const dups: string[] = [];
        for (const id of ids) {
          const lower = id.toLowerCase();
          if (seen.has(lower)) {
            dups.push(id);
          } else {
            seen.add(lower);
          }
        }
        return dups;
      });
      expect(duplicates, `Duplicate heading IDs on ${apiPath}`).toEqual([]);
    }

    expect(consoleErrors).toEqual([]);
  });

  test('@root-compat serves root guide llms.txt and Docs authoritative AI artifacts including hidden .well-known files', async ({
    request,
  }) => {
    // Root guide llms.txt exists and links to docs/ authoritative corpus
    const rootLlmsRes = await request.get(`${BASE_PATH}llms.txt`);
    expect(rootLlmsRes.status()).toBe(200);
    const rootLlms = await rootLlmsRes.text();
    expect(rootLlms).toContain(SITE.editorUrl);
    expect(rootLlms).toContain(`${SITE.docsUrl}llms.txt`);
    expect(rootLlms).toContain(`${SITE.docsUrl}llms-full.txt`);
    expect(rootLlms).toContain(`${SITE.docsUrl}api/docs/pages.json`);
    expect(rootLlms).toContain(`${SITE.docsUrl}openapi.json`);

    // Full corpus & JSON API are NOT duplicated at project root
    expect((await request.get(`${BASE_PATH}llms-full.txt`)).status()).toBe(404);
    expect((await request.get(`${BASE_PATH}openapi.json`)).status()).toBe(404);

    // Authoritative AI artifacts under docs/
    for (const relPath of [
      'llms.txt',
      'llms-full.txt',
      'index.md',
      'en.md',
      'api/docs/pages.json',
      'api/docs/navigation.json',
      'openapi.json',
      'agent-readability.json',
      'skill.md',
      '.well-known/agent-skills/index.json',
      '.well-known/api-catalog',
      '.well-known/ai-catalog.json',
      '.well-known/ard.json',
      'sitemap.xml',
      'robots.txt',
    ]) {
      const res = await request.get(`${DOCS_BASE_SLASH}${relPath}`);
      expect(res.status(), `Expected 200 for ${DOCS_BASE_SLASH}${relPath}`).toBe(200);
    }

    const pagesJson = (await (
      await request.get(`${DOCS_BASE_SLASH}api/docs/pages.json`)
    ).json()) as {
      readonly count: number;
      readonly pages: readonly { readonly url: string }[];
    };
    expect(pagesJson.count).toBe(38);
    for (const item of pagesJson.pages) {
      expect(item.url.startsWith(SITE.docsUrlNoTrailing)).toBe(true);
    }
  });

  test('@root-compat serves bilingual custom 404 with HTTP 404 status, return links, and no unconditional redirect', async ({
    page,
    request,
  }) => {
    const missingPaths = [
      `${BASE_PATH}this-page-does-not-exist/`,
      `${DOCS_BASE_SLASH}nonexistent-section/deep/path/`,
    ];

    for (const missingPath of missingPaths) {
      const httpRes = await request.get(missingPath, { maxRedirects: 0 });
      expect(httpRes.status(), `Expected strict HTTP 404 for ${missingPath}`).toBe(404);
      expect(httpRes.headers()['content-type']).toContain('text/html');

      const navRes = await page.goto(missingPath, { waitUntil: 'networkidle' });
      expect(navRes?.status()).toBe(404);

      // Must remain on the requested URL (no SPA redirect)
      expect(new URL(page.url()).pathname).toBe(missingPath);
      await expect(page.getByTestId('gradator-404')).toBeVisible();
      await expect(page.locator('h1')).toContainText('ページが見つかりません');
      await expect(page.locator('h1')).toContainText('Page Not Found');
      await expect(page.getByTestId('404-link-editor')).toHaveAttribute('href', BASE_PATH);
      await expect(page.getByTestId('404-link-docs-ja')).toHaveAttribute('href', DOCS_BASE_SLASH);
      await expect(page.getByTestId('404-link-docs-en')).toHaveAttribute(
        'href',
        `${DOCS_BASE_SLASH}en/`,
      );
    }

    // Verify return link actually navigates cleanly to Editor
    await page.getByTestId('404-link-editor').click();
    await expect(page.getByRole('heading', { name: 'Gradator 2' })).toBeVisible();
  });
});
