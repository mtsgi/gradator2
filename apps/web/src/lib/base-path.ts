export const DEFAULT_LOCAL_BASE_PATH = '/';
export const DEFAULT_PAGES_BASE_PATH = '/gradator2/';

/**
 * Vite の `base` オプションおよび GitHub Pages サブパス配信で利用できるよう、
 * パス文字列を先頭・末尾スラッシュ付きの正規形式（例: `'/'`, `'/gradator2/'`）へ正規化します。
 */
export function normalizeBasePath(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '' || /^\/+$/.test(trimmed)) {
    return '/';
  }

  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(trimmed) || trimmed.startsWith('//')) {
    throw new Error(`Base path must be a pathname, not a URL: "${raw}"`);
  }

  if (trimmed.includes('?') || trimmed.includes('#') || trimmed.includes('\\')) {
    throw new Error(`Base path contains unsupported characters: "${raw}"`);
  }

  const segments = trimmed.split('/').filter((segment) => segment.length > 0);
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    throw new Error(`Base path must not contain relative segments: "${raw}"`);
  }

  if (segments.length === 0) {
    return '/';
  }

  return `/${segments.join('/')}/`;
}

/**
 * 環境変数の値からベースパスを解決します。
 * - `undefined`（未設定）の場合のみ `fallbackBase` を採用します。
 * - 空文字 `""`（独自ドメイン時の `actions/configure-pages` の `base_path` 出力）は
 *   フォールバックさせず `'/'` へ正規化します。
 */
export function resolveBasePath(
  envValue: string | undefined,
  fallbackBase: string = DEFAULT_LOCAL_BASE_PATH,
): string {
  return normalizeBasePath(envValue === undefined ? fallbackBase : envValue);
}
