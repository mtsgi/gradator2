import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCAL_BASE_PATH,
  DEFAULT_PAGES_BASE_PATH,
  normalizeBasePath,
  resolveBasePath,
} from './base-path.ts';

describe('normalizeBasePath', () => {
  it('normalizes root and empty strings to "/"', () => {
    expect(normalizeBasePath('')).toBe('/');
    expect(normalizeBasePath('   ')).toBe('/');
    expect(normalizeBasePath('/')).toBe('/');
    expect(normalizeBasePath('///')).toBe('/');
  });

  it('normalizes single and multi-segment subpaths with leading and trailing slashes', () => {
    expect(normalizeBasePath('/gradator2')).toBe('/gradator2/');
    expect(normalizeBasePath('gradator2')).toBe('/gradator2/');
    expect(normalizeBasePath('/gradator2/')).toBe('/gradator2/');
    expect(normalizeBasePath('  /gradator2//  ')).toBe('/gradator2/');
    expect(normalizeBasePath('/org/gradator2')).toBe('/org/gradator2/');
    expect(normalizeBasePath('org//gradator2/')).toBe('/org/gradator2/');
  });

  it('rejects URLs, query/hash characters, backslashes, and relative dot segments', () => {
    expect(() => normalizeBasePath('https://mtsgi.github.io/gradator2/')).toThrow(/pathname/i);
    expect(() => normalizeBasePath('http://localhost/gradator2/')).toThrow(/pathname/i);
    expect(() => normalizeBasePath('//mtsgi.github.io/gradator2/')).toThrow(/pathname/i);
    expect(() => normalizeBasePath('/gradator2?foo=bar')).toThrow(/unsupported/i);
    expect(() => normalizeBasePath('/gradator2#section')).toThrow(/unsupported/i);
    expect(() => normalizeBasePath('\\gradator2\\')).toThrow(/unsupported/i);
    expect(() => normalizeBasePath('/../gradator2')).toThrow(/relative/i);
    expect(() => normalizeBasePath('./gradator2')).toThrow(/relative/i);
  });
});

describe('resolveBasePath', () => {
  it('uses the fallback when env value is undefined', () => {
    expect(resolveBasePath(undefined)).toBe(DEFAULT_LOCAL_BASE_PATH);
    expect(resolveBasePath(undefined, DEFAULT_PAGES_BASE_PATH)).toBe('/gradator2/');
  });

  it('treats an explicit empty string as root "/" (custom domain configure-pages output)', () => {
    expect(resolveBasePath('', DEFAULT_PAGES_BASE_PATH)).toBe('/');
    expect(resolveBasePath('   ', DEFAULT_PAGES_BASE_PATH)).toBe('/');
  });

  it('normalizes explicit env values including configure-pages subpath output without trailing slash', () => {
    expect(resolveBasePath('/gradator2', DEFAULT_LOCAL_BASE_PATH)).toBe('/gradator2/');
    expect(resolveBasePath('/gradator2/', DEFAULT_LOCAL_BASE_PATH)).toBe('/gradator2/');
    expect(resolveBasePath('/', DEFAULT_PAGES_BASE_PATH)).toBe('/');
  });
});
