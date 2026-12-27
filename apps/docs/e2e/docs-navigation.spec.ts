import { expect, test } from '@playwright/test';
import { resolveSiteConfig } from '../../../scripts/lib/site-config.ts';

const SITE = resolveSiteConfig({ mode: 'docs', env: process.env });
const BASE = SITE.docsBaseNoTrailing;

test.describe('Gradator 2 Docs navigation, i18n, search, theme, and responsive layout', () => {
  test('serves under /gradator2/docs/ subpath, redirects bare base, and 404s outside subpath', async ({
    page,
    request,
  }) => {
    const outsideRes = await request.get('/getting-started');
    expect(outsideRes.status()).toBe(404);

    const bareRes = await request.get(BASE, { maxRedirects: 0 });
    expect(bareRes.status()).toBe(301);
    expect(bareRes.headers().location).toBe(`${BASE}/`);

    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().endsWith('/favicon.ico')) {
        failedResponses.push(`${String(res.status())} ${res.url()}`);
      }
    });

    await page.goto(`${BASE}/`);
    await expect(page.locator('h1')).toContainText('Gradator 2 ドキュメント');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test('supports deep URL access across all 8 sections in Japanese and English', async ({
    page,
  }) => {
    const routes: readonly {
      readonly path: string;
      readonly heading: string;
      readonly lang: string;
    }[] = [
      { path: `${BASE}/getting-started`, heading: 'Getting Started', lang: 'ja' },
      { path: `${BASE}/editor-guide`, heading: 'Editor Guide', lang: 'ja' },
      { path: `${BASE}/concepts`, heading: 'Concepts', lang: 'ja' },
      {
        path: `${BASE}/guides/serialization-and-parsing`,
        heading: 'CSS Serializer と Parser',
        lang: 'ja',
      },
      { path: `${BASE}/examples`, heading: 'Examples', lang: 'ja' },
      { path: `${BASE}/playground`, heading: 'Playground', lang: 'ja' },
      { path: `${BASE}/api-reference/core`, heading: '@gradator/core API', lang: 'ja' },
      { path: `${BASE}/compatibility`, heading: 'Compatibility & Constraints', lang: 'ja' },
      { path: `${BASE}/en/`, heading: 'Gradator 2 Documentation', lang: 'en' },
      { path: `${BASE}/en/getting-started/quickstart`, heading: 'Quickstart', lang: 'en' },
      {
        path: `${BASE}/en/editor-guide/presets-and-import`,
        heading: 'Presets, JSON Import/Export',
        lang: 'en',
      },
      { path: `${BASE}/en/api-reference/css`, heading: '@gradator/css API', lang: 'en' },
      { path: `${BASE}/en/compatibility`, heading: 'Compatibility & Constraints', lang: 'en' },
    ];

    for (const entry of routes) {
      await page.goto(entry.path);
      await expect(page.locator('h1')).toContainText(entry.heading);
      await expect(page.locator('html')).toHaveAttribute('lang', entry.lang);
    }
  });

  test('switches between Japanese and English corresponding pages via language switcher', async ({
    page,
  }) => {
    await page.goto(`${BASE}/getting-started`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');

    const jaSwitcher = page.locator('header summary').filter({ hasText: '日本語' }).first();
    await expect(jaSwitcher).toBeVisible();
    await jaSwitcher.click();

    const enLink = page.locator('header a[href*="/gradator2/docs/en/getting-started"]').first();
    await expect(enLink).toBeVisible();
    await enLink.click();

    await expect(page).toHaveURL(/\/gradator2\/docs\/en\/getting-started\/?$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('h1')).toContainText('Getting Started');

    const enSwitcher = page.locator('header summary').filter({ hasText: 'English' }).first();
    await expect(enSwitcher).toBeVisible();
    await enSwitcher.click();

    const jaLink = page.locator('header a[href="/gradator2/docs/getting-started"]').first();
    await expect(jaLink).toBeVisible();
    await jaLink.click();

    await expect(page).toHaveURL(/\/gradator2\/docs\/getting-started\/?$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  });

  test('supports Japanese and English client-side search', async ({ page }) => {
    await page.goto(`${BASE}/`);

    const searchBtn = page
      .locator('button[aria-label*="検索"], button[aria-label*="Search"]')
      .first();
    await expect(searchBtn).toBeVisible();
    await searchBtn.click();

    const searchInput = page
      .locator('input[type="search"], input[placeholder*="検索"], input[placeholder*="Search"]')
      .first();
    await expect(searchInput).toBeVisible();
    await searchInput.fill('プリセット');
    await expect(page.locator('a[href*="/editor-guide/presets-and-import"]').first()).toBeVisible();

    await page.goto(`${BASE}/en/`);
    const enSearchBtn = page
      .locator('button[aria-label*="Search"], button[aria-label*="検索"]')
      .first();
    await enSearchBtn.click();
    const enSearchInput = page
      .locator('input[type="search"], input[placeholder*="Search"]')
      .first();
    await expect(enSearchInput).toBeVisible();
    await enSearchInput.fill('validateGradient');
    await expect(
      page
        .locator('a[href*="/en/"]')
        .filter({ hasText: /Validation|API|Immutability/i })
        .first(),
    ).toBeVisible();
  });

  test('toggles light/dark mode and updates in-page interactive demo', async ({ page }) => {
    await page.goto(`${BASE}/`);

    const initialTheme = await page.locator('html').getAttribute('data-theme');
    const themeToggle = page
      .locator(
        'button[aria-label*="テーマ"], button[aria-label*="theme" i], button[aria-label*="ダーク"], button[aria-label*="ライト"]',
      )
      .first();
    await expect(themeToggle).toBeVisible();
    await themeToggle.click();
    const toggledTheme = await page.locator('html').getAttribute('data-theme');
    expect(toggledTheme).not.toBe(initialTheme);

    const demo = page.getByTestId('param-demo-linear');
    await expect(demo).toBeVisible();
    const codeBefore = await demo.locator('pre code').textContent();
    await demo.locator('input[type="checkbox"]').check();
    const codeAfter = await demo.locator('pre code').textContent();
    expect(codeBefore).toContain('linear-gradient(');
    expect(codeAfter).toContain('repeating-linear-gradient(');
  });

  test('renders unique heading IDs on API Reference pages with zero DOM duplicates', async ({
    page,
  }) => {
    for (const url of [
      `${BASE}/api-reference/core`,
      `${BASE}/api-reference/css`,
      `${BASE}/en/api-reference/core`,
      `${BASE}/en/api-reference/css`,
    ]) {
      await page.goto(url);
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
      expect(duplicates, `Duplicate DOM heading IDs on ${url}`).toEqual([]);
    }
  });

  test('has no horizontal overflow on Desktop (1280px) and Mobile (375px)', async ({ page }) => {
    const viewports = [
      { width: 1280, height: 800 },
      { width: 375, height: 812 },
    ];
    const pages = [`${BASE}/`, `${BASE}/en/`, `${BASE}/compatibility`, `${BASE}/api-reference/css`];

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      for (const url of pages) {
        await page.goto(url);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(
          overflow,
          `Horizontal overflow at ${String(vp.width)}px on ${url}`,
        ).toBeLessThanOrEqual(1);
      }
    }
  });
});
