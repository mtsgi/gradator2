import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GradatorBuildInfo } from './lib/build-info-types.ts';
import {
  formatBuildInfoJson,
  renderCustom404Html,
  renderRootLlmsTxt,
} from './lib/pages-artifacts.ts';
import { resolveSiteConfig } from './lib/site-config.ts';
import {
  EXPECTED_DOCS_ROUTE_SLUGS,
  REQUIRED_DOCS_AI_ARTIFACTS,
  verifyPagesArtifact,
} from './verify-pages-artifact.ts';

const SHA = '6343311aabbccddeeff00112233445566778899a';

function createValidArtifactFixture(origin: string, basePath: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'gradator-verify-pages-'));
  const site = resolveSiteConfig({
    mode: 'pages',
    env: { GRADATOR_SITE_ORIGIN: origin, GRADATOR_BASE_PATH: basePath },
  });
  const buildInfo: GradatorBuildInfo = {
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

  const write = (rel: string, content: string): void => {
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
  };

  // Root Editor files
  write(
    'index.html',
    `<!doctype html><html><head><link rel="icon" href="${site.basePath}favicon.svg"><link rel="stylesheet" href="${site.basePath}assets/app.css"></head><body><div id="app"></div><script type="module" src="${site.basePath}assets/app.js"></script></body></html>`,
  );
  write('favicon.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  write('assets/app.js', `export const sha = "${SHA}";`);
  write('assets/app.css', 'body { background: #17191e; }');
  write('build-info.json', formatBuildInfoJson(buildInfo));
  write('llms.txt', renderRootLlmsTxt(site, buildInfo));
  write('404.html', renderCustom404Html(site));

  // Docs routes & .md mirrors
  for (const slug of EXPECTED_DOCS_ROUTE_SLUGS) {
    const jaHtml = slug === '' ? 'docs/index.html' : `docs/${slug}/index.html`;
    const enHtml = slug === '' ? 'docs/en/index.html' : `docs/en/${slug}/index.html`;
    const jaMd = slug === '' ? 'docs/index.md' : `docs/${slug}.md`;
    const enMd = slug === '' ? 'docs/en.md' : `docs/en/${slug}.md`;
    write(
      jaHtml,
      `<!doctype html><html lang="ja"><head><link rel="canonical" href="${site.docsUrlNoTrailing}/"></head><body><a href="${site.editorUrl}">エディタ</a><a href="${buildInfo.commitUrl}">${buildInfo.shortSha}</a></body></html>`,
    );
    write(enHtml, `<!doctype html><html lang="en"><body><h1>EN</h1></body></html>`);
    write(jaMd, '# JA');
    write(enMd, '# EN');
  }

  for (const rel of REQUIRED_DOCS_AI_ARTIFACTS) {
    write(`docs/${rel}`, '{}');
  }

  write(
    'docs/llms.txt',
    `# Gradator 2 ドキュメント\n${site.docsUrlNoTrailing}\n${site.docsUrlNoTrailing}/en\n`,
  );
  write('docs/llms-full.txt', 'runQuickstart UNSUPPORTED_SYNTAX');
  write(
    'docs/api/docs/pages.json',
    JSON.stringify({
      count: EXPECTED_DOCS_ROUTE_SLUGS.length * 2,
      pages: [
        ...EXPECTED_DOCS_ROUTE_SLUGS.map((slug) => ({
          locale: 'ja',
          url: `${site.docsUrlNoTrailing}/${slug}`,
          markdownUrl: `${site.docsUrlNoTrailing}/${slug || 'index'}.md`,
        })),
        ...EXPECTED_DOCS_ROUTE_SLUGS.map((slug) => ({
          locale: 'en',
          url: `${site.docsUrlNoTrailing}/en/${slug}`,
          markdownUrl: `${site.docsUrlNoTrailing}/en/${slug || 'index'}.md`,
        })),
      ],
    }),
  );
  write('docs/openapi.json', JSON.stringify({ openapi: '3.1.0', paths: { '/pages': {} } }));
  write(
    'docs/agent-readability.json',
    JSON.stringify({
      artifacts: {
        llmsTxt: `${site.docsUrlNoTrailing}/llms.txt`,
        llmsFullTxt: `${site.docsUrlNoTrailing}/llms-full.txt`,
      },
    }),
  );
  write('docs/sitemap.xml', `<urlset><url><loc>${site.docsUrlNoTrailing}/</loc></url></urlset>`);
  write(
    'docs/blume-search.json',
    JSON.stringify([
      ...EXPECTED_DOCS_ROUTE_SLUGS.map(() => ({ locale: 'ja' })),
      ...EXPECTED_DOCS_ROUTE_SLUGS.map(() => ({ locale: 'en' })),
    ]),
  );

  return dir;
}

describe('verifyPagesArtifact negative & regression checks', () => {
  it('passes for valid subpath, root, and custom subpath artifacts', () => {
    for (const [origin, base] of [
      ['https://mtsgi.github.io', '/gradator2/'],
      ['https://gradator.example.com', ''],
      ['https://preview.example.com', '/custom/sub/'],
    ] as const) {
      const dir = createValidArtifactFixture(origin, base);
      try {
        expect(() =>
          verifyPagesArtifact(dir, {
            GRADATOR_SITE_ORIGIN: origin,
            GRADATOR_BASE_PATH: base,
          }),
        ).not.toThrow();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('fails when hidden .well-known file is missing, root duplicates llms-full.txt, wrong base is passed, or 404 redirects', () => {
    const dir = createValidArtifactFixture('https://mtsgi.github.io', '/gradator2/');
    try {
      // Wrong base fails
      expect(() =>
        verifyPagesArtifact(dir, {
          GRADATOR_SITE_ORIGIN: 'https://mtsgi.github.io',
          GRADATOR_BASE_PATH: '/wrong-base/',
        }),
      ).toThrow(/does not start with expected base/i);

      // Root duplicate llms-full.txt fails
      writeFileSync(path.join(dir, 'llms-full.txt'), 'duplicate', 'utf8');
      expect(() => verifyPagesArtifact(dir, {})).toThrow(/not duplicated at project root/i);
      rmSync(path.join(dir, 'llms-full.txt'));

      // Missing hidden .well-known file fails
      rmSync(path.join(dir, 'docs', '.well-known', 'agent-skills', 'index.json'));
      expect(() => verifyPagesArtifact(dir, {})).toThrow(/\.well-known\/agent-skills\/index\.json/);
      writeFileSync(path.join(dir, 'docs', '.well-known', 'agent-skills', 'index.json'), '{}');

      // Internal docs leakage fails
      writeFileSync(path.join(dir, 'docs', 'architecture.md'), '# internal', 'utf8');
      expect(() => verifyPagesArtifact(dir, {})).toThrow(/Forbidden internal repository path/i);
      rmSync(path.join(dir, 'docs', 'architecture.md'));

      // Unconditional redirect in 404 fails
      writeFileSync(
        path.join(dir, '404.html'),
        '<html><head><meta http-equiv="refresh" content="0;url=/gradator2/"></head><body>ページが見つかりません Page Not Found <a href="/gradator2/"></a><a href="/gradator2/docs/"></a><a href="/gradator2/docs/en/"></a></body></html>',
        'utf8',
      );
      expect(() => verifyPagesArtifact(dir, {})).toThrow(/must NOT redirect/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
