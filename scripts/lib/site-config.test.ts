import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAGES_BASE_PATH,
  DEFAULT_SITE_ORIGIN,
  deriveDocsBasePath,
  deriveEditorBasePathFromDocsBase,
  normalizeBasePath,
  normalizeSiteOrigin,
  resolveSiteConfig,
} from './site-config.ts';

describe('normalizeSiteOrigin', () => {
  it('normalizes valid http and https origins without trailing slashes', () => {
    expect(normalizeSiteOrigin('https://mtsgi.github.io')).toBe('https://mtsgi.github.io');
    expect(normalizeSiteOrigin('https://mtsgi.github.io/')).toBe('https://mtsgi.github.io');
    expect(normalizeSiteOrigin('  https://gradator.example.com/  ')).toBe(
      'https://gradator.example.com',
    );
    expect(normalizeSiteOrigin('http://127.0.0.1:4174/')).toBe('http://127.0.0.1:4174');
  });

  it('rejects empty strings, invalid schemes, paths, queries, hashes, and credentials', () => {
    expect(() => normalizeSiteOrigin('')).toThrow(/empty/i);
    expect(() => normalizeSiteOrigin('   ')).toThrow(/empty/i);
    expect(() => normalizeSiteOrigin('ftp://example.com')).toThrow(/http or https/i);
    expect(() => normalizeSiteOrigin('javascript:alert(1)')).toThrow(/http or https/i);
    expect(() => normalizeSiteOrigin('https://mtsgi.github.io/gradator2')).toThrow(/path segment/i);
    expect(() => normalizeSiteOrigin('https://mtsgi.github.io/?a=1')).toThrow(/query or hash/i);
    expect(() => normalizeSiteOrigin('https://mtsgi.github.io/#top')).toThrow(/query or hash/i);
    expect(() => normalizeSiteOrigin('https://user:pass@example.com')).toThrow(/credentials/i);
    expect(() => normalizeSiteOrigin('not-a-url')).toThrow(/invalid/i);
  });
});

describe('deriveDocsBasePath & deriveEditorBasePathFromDocsBase', () => {
  it('derives docs subpaths for root, project subpath, and nested subpaths', () => {
    expect(deriveDocsBasePath('/')).toEqual({ withTrailing: '/docs/', withoutTrailing: '/docs' });
    expect(deriveDocsBasePath('/gradator2/')).toEqual({
      withTrailing: '/gradator2/docs/',
      withoutTrailing: '/gradator2/docs',
    });
    expect(deriveDocsBasePath('/custom/sub')).toEqual({
      withTrailing: '/custom/sub/docs/',
      withoutTrailing: '/custom/sub/docs',
    });
  });

  it('derives editor base path back from docs base path', () => {
    expect(deriveEditorBasePathFromDocsBase('/gradator2/docs/')).toBe('/gradator2/');
    expect(deriveEditorBasePathFromDocsBase('/docs/')).toBe('/');
    expect(deriveEditorBasePathFromDocsBase('/custom/sub/docs')).toBe('/custom/sub/');
    expect(deriveEditorBasePathFromDocsBase('/')).toBe('/');
  });
});

describe('resolveSiteConfig', () => {
  it('defaults pages mode to GitHub Pages project site URLs', () => {
    const config = resolveSiteConfig({ mode: 'pages', env: {} });
    expect(config.siteOrigin).toBe(DEFAULT_SITE_ORIGIN);
    expect(config.basePath).toBe(DEFAULT_PAGES_BASE_PATH);
    expect(config.docsBasePath).toBe('/gradator2/docs/');
    expect(config.docsBaseNoTrailing).toBe('/gradator2/docs');
    expect(config.editorUrl).toBe('https://mtsgi.github.io/gradator2/');
    expect(config.docsUrl).toBe('https://mtsgi.github.io/gradator2/docs/');
    expect(config.docsEnUrl).toBe('https://mtsgi.github.io/gradator2/docs/en/');
    expect(config.docsPlaygroundUrl).toBe('https://mtsgi.github.io/gradator2/docs/playground/');
  });

  it('handles root ("/") custom domain from configure-pages empty base_path', () => {
    const config = resolveSiteConfig({
      mode: 'pages',
      env: {
        GRADATOR_SITE_ORIGIN: 'https://gradator.example.com',
        GRADATOR_BASE_PATH: '',
      },
    });
    expect(config.siteOrigin).toBe('https://gradator.example.com');
    expect(config.basePath).toBe('/');
    expect(config.basePathNoTrailing).toBe('');
    expect(config.docsBasePath).toBe('/docs/');
    expect(config.docsBaseNoTrailing).toBe('/docs');
    expect(config.editorUrl).toBe('https://gradator.example.com/');
    expect(config.docsUrl).toBe('https://gradator.example.com/docs/');
  });

  it('handles custom nested subpaths cleanly', () => {
    const config = resolveSiteConfig({
      mode: 'pages',
      env: {
        GRADATOR_SITE_ORIGIN: 'https://preview.example.com/',
        GRADATOR_BASE_PATH: 'tools/gradator',
      },
    });
    expect(config.basePath).toBe('/tools/gradator/');
    expect(config.docsBasePath).toBe('/tools/gradator/docs/');
    expect(config.editorUrl).toBe('https://preview.example.com/tools/gradator/');
    expect(config.docsUrl).toBe('https://preview.example.com/tools/gradator/docs/');
  });

  it('preserves compatibility with legacy GRADATOR_DOCS_SITE and GRADATOR_DOCS_BASE in docs mode', () => {
    const config = resolveSiteConfig({
      mode: 'docs',
      env: {
        GRADATOR_DOCS_SITE: 'https://docs.example.com',
        GRADATOR_DOCS_BASE: '/custom/docs',
      },
    });
    expect(config.siteOrigin).toBe('https://docs.example.com');
    expect(config.basePath).toBe('/custom/');
    expect(config.docsBasePath).toBe('/custom/docs/');
    expect(config.editorUrl).toBe('https://docs.example.com/custom/');
    expect(config.docsUrl).toBe('https://docs.example.com/custom/docs/');
  });

  it('rejects contradictory shared and docs-specific environment variables', () => {
    expect(() =>
      resolveSiteConfig({
        mode: 'pages',
        env: {
          GRADATOR_SITE_ORIGIN: 'https://gradator.example.com',
          GRADATOR_DOCS_SITE: 'https://other.example.com',
        },
      }),
    ).toThrow(/conflicting origin/i);

    expect(() =>
      resolveSiteConfig({
        mode: 'pages',
        env: {
          GRADATOR_BASE_PATH: '/gradator2/',
          GRADATOR_DOCS_BASE: '/other/docs/',
        },
      }),
    ).toThrow(/conflicting base path/i);

    expect(() =>
      resolveSiteConfig({
        mode: 'docs',
        env: {
          GRADATOR_BASE_PATH: '/',
          GRADATOR_DOCS_BASE: '/gradator2/docs',
        },
      }),
    ).toThrow(/conflicting base paths/i);

    expect(() =>
      resolveSiteConfig({
        mode: 'pages',
        env: {
          GRADATOR_SITE_ORIGIN: '',
        },
      }),
    ).toThrow(/empty/i);
  });

  it('supports web local dev default base "/" while keeping public docsUrl fallback', () => {
    const config = resolveSiteConfig({ mode: 'web', env: {} });
    expect(config.basePath).toBe('/');
    expect(config.docsUrl).toBe('https://mtsgi.github.io/gradator2/docs/');
    expect(normalizeBasePath('/gradator2')).toBe('/gradator2/');
  });
});
