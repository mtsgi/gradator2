import { describe, expect, it } from 'vitest';
import { resolveEditorDocsLinks } from './site-links.ts';

describe('resolveEditorDocsLinks', () => {
  it('resolves same-origin subpath links in production builds', () => {
    const subpath = resolveEditorDocsLinks({
      isProd: true,
      baseUrl: '/gradator2/',
      configuredDocsUrl: 'https://mtsgi.github.io/gradator2/docs/',
    });
    expect(subpath.documentation).toBe('/gradator2/docs/');
    expect(subpath.editorGuide).toBe('/gradator2/docs/editor-guide/');
    expect(subpath.apiReference).toBe('/gradator2/docs/api-reference/');
    expect(subpath.playground).toBe('/gradator2/docs/playground/');

    const root = resolveEditorDocsLinks({
      isProd: true,
      baseUrl: '/',
      configuredDocsUrl: 'https://gradator.example.com/docs/',
    });
    expect(root.documentation).toBe('/docs/');
    expect(root.editorGuide).toBe('/docs/editor-guide/');
    expect(root.apiReference).toBe('/docs/api-reference/');
    expect(root.playground).toBe('/docs/playground/');
  });

  it('uses configured public docsUrl or explicit dev override in local dev mode', () => {
    const devDefault = resolveEditorDocsLinks({
      isProd: false,
      baseUrl: '/',
      configuredDocsUrl: 'https://mtsgi.github.io/gradator2/docs/',
    });
    expect(devDefault.documentation).toBe('https://mtsgi.github.io/gradator2/docs/');
    expect(devDefault.playground).toBe('https://mtsgi.github.io/gradator2/docs/playground/');

    const devOverride = resolveEditorDocsLinks({
      isProd: false,
      baseUrl: '/',
      configuredDocsUrl: 'https://mtsgi.github.io/gradator2/docs/',
      devDocsUrlOverride: 'http://127.0.0.1:4175/gradator2/docs',
    });
    expect(devOverride.documentation).toBe('http://127.0.0.1:4175/gradator2/docs/');
    expect(devOverride.apiReference).toBe('http://127.0.0.1:4175/gradator2/docs/api-reference/');
  });
});
