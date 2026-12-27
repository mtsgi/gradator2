import { expect, test } from '@playwright/test';
import { resolveSiteConfig } from '../../../scripts/lib/site-config.ts';

const SITE = resolveSiteConfig({ mode: 'docs', env: process.env });
const BASE = SITE.docsBaseNoTrailing;
const SITE_BASE = SITE.docsUrlNoTrailing;

test.describe('Gradator 2 Docs static AI artifacts', () => {
  test('serves llms.txt, llms-full.txt, and per-page Markdown mirrors under subpath', async ({
    request,
  }) => {
    const llmsRes = await request.get(`${BASE}/llms.txt`);
    expect(llmsRes.status()).toBe(200);
    const llmsText = await llmsRes.text();
    expect(llmsText).toContain(SITE_BASE);
    expect(llmsText).toContain(`${SITE_BASE}/en`);
    expect(llmsText).toContain('@gradator/core');
    expect(llmsText).toContain('@gradator/css');

    const llmsFullRes = await request.get(`${BASE}/llms-full.txt`);
    expect(llmsFullRes.status()).toBe(200);
    const llmsFullText = await llmsFullRes.text();
    expect(llmsFullText).toContain('runQuickstart');
    expect(llmsFullText).toContain('UNSUPPORTED_SYNTAX');

    for (const mdPath of [
      `${BASE}/index.md`,
      `${BASE}/en.md`,
      `${BASE}/getting-started/quickstart.md`,
      `${BASE}/en/getting-started/quickstart.md`,
      `${BASE}/api-reference/core.md`,
      `${BASE}/en/api-reference/css.md`,
    ]) {
      const mdRes = await request.get(mdPath);
      expect(mdRes.status(), `Expected 200 for ${mdPath}`).toBe(200);
      const mdText = await mdRes.text();
      expect(mdText.length).toBeGreaterThan(100);
    }
  });

  test('serves static JSON API, OpenAPI 3.1, and discovery manifests with matching subpath URLs', async ({
    request,
  }) => {
    const pagesRes = await request.get(`${BASE}/api/docs/pages.json`);
    expect(pagesRes.status()).toBe(200);
    const pagesJson = (await pagesRes.json()) as {
      readonly count: number;
      readonly pages: readonly {
        readonly locale: string;
        readonly url: string;
        readonly json: string;
      }[];
    };
    expect(pagesJson.count).toBeGreaterThanOrEqual(38);
    expect(pagesJson.pages.some((p) => p.locale === 'ja')).toBe(true);
    expect(pagesJson.pages.some((p) => p.locale === 'en')).toBe(true);
    for (const p of pagesJson.pages) {
      expect(p.url.startsWith(SITE_BASE)).toBe(true);
    }

    const navRes = await request.get(`${BASE}/api/docs/navigation.json`);
    expect(navRes.status()).toBe(200);

    const openApiRes = await request.get(`${BASE}/openapi.json`);
    expect(openApiRes.status()).toBe(200);
    const openApiJson = (await openApiRes.json()) as { readonly openapi: string };
    expect(openApiJson.openapi).toMatch(/^3\.1\./);

    const readabilityRes = await request.get(`${BASE}/agent-readability.json`);
    expect(readabilityRes.status()).toBe(200);
    const readability = (await readabilityRes.json()) as {
      readonly artifacts: { readonly llmsTxt: string; readonly llmsFullTxt: string };
    };
    expect(readability.artifacts.llmsTxt).toBe(`${SITE_BASE}/llms.txt`);
    expect(readability.artifacts.llmsFullTxt).toBe(`${SITE_BASE}/llms-full.txt`);

    for (const wellKnown of [
      `${BASE}/skill.md`,
      `${BASE}/.well-known/agent-skills/index.json`,
      `${BASE}/.well-known/ai-catalog.json`,
      `${BASE}/.well-known/ard.json`,
      `${BASE}/.well-known/api-catalog`,
    ]) {
      const res = await request.get(wellKnown);
      expect(res.status(), `Expected 200 for ${wellKnown}`).toBe(200);
    }
  });
});
