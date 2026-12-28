import { describe, expect, it } from 'vitest';
import type { GradatorBuildInfo } from './build-info-types.ts';
import { renderCustom404Html, renderRootLlmsTxt } from './pages-artifacts.ts';
import { resolveSiteConfig } from './site-config.ts';

const SHA = '6343311aabbccddeeff00112233445566778899a';

function makeBuildInfo(origin: string, basePath: string): GradatorBuildInfo {
  const site = resolveSiteConfig({
    mode: 'pages',
    env: { GRADATOR_SITE_ORIGIN: origin, GRADATOR_BASE_PATH: basePath },
  });
  return {
    schemaVersion: 1,
    commitSha: SHA,
    shortSha: SHA.slice(0, 7),
    commitUrl: `https://github.com/mtsgi/gradator2/commit/${SHA}`,
    dirty: false,
    builtAt: '2026-12-27T00:00:00.000Z',
    releaseStatus: 'development',
    npmPublished: false,
    publishMode: 'auto',
    targetRef: 'master',
    packages: { core: '0.1.0', css: '0.1.0', web: '0.1.0', docs: '0.1.0' },
    site: {
      origin: site.siteOrigin,
      basePath: site.basePath,
      editorUrl: site.editorUrl,
      docsUrl: site.docsUrl,
    },
  };
}

describe('pages-artifacts generators', () => {
  it('generates project root guide llms.txt pointing to authoritative docs/ AI artifacts', () => {
    const site = resolveSiteConfig({ mode: 'pages', env: {} });
    const text = renderRootLlmsTxt(site, makeBuildInfo('https://mtsgi.github.io', '/gradator2/'));

    expect(text).toContain('https://mtsgi.github.io/gradator2/');
    expect(text).toContain('https://mtsgi.github.io/gradator2/docs/llms.txt');
    expect(text).toContain('https://mtsgi.github.io/gradator2/docs/llms-full.txt');
    expect(text).toContain('https://mtsgi.github.io/gradator2/docs/api/docs/pages.json');
    expect(text).toContain('https://mtsgi.github.io/gradator2/docs/openapi.json');
    expect(text).toContain(
      'https://mtsgi.github.io/gradator2/docs/.well-known/agent-skills/index.json',
    );
    expect(text).toContain('NOT yet published on npm');
    expect(text).toContain('GitHub Pages');
  });

  it('generates bilingual custom 404 HTML for both subpath and root deployments without redirects', () => {
    const subpathSite = resolveSiteConfig({ mode: 'pages', env: {} });
    const subpathHtml = renderCustom404Html(subpathSite);
    expect(subpathHtml).toContain('ページが見つかりません');
    expect(subpathHtml).toContain('Page Not Found');
    expect(subpathHtml).toContain('href="/gradator2/"');
    expect(subpathHtml).toContain('href="/gradator2/docs/"');
    expect(subpathHtml).toContain('href="/gradator2/docs/en/"');
    expect(subpathHtml).not.toMatch(/http-equiv=["']?refresh/i);
    expect(subpathHtml).not.toMatch(/window\.location|location\.replace/i);

    const rootSite = resolveSiteConfig({
      mode: 'pages',
      env: { GRADATOR_SITE_ORIGIN: 'https://gradator.example.com', GRADATOR_BASE_PATH: '' },
    });
    const rootHtml = renderCustom404Html(rootSite);
    expect(rootHtml).toContain('href="/"');
    expect(rootHtml).toContain('href="/docs/"');
    expect(rootHtml).toContain('href="/docs/en/"');
  });
});
