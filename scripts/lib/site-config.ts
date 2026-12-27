export const DEFAULT_SITE_ORIGIN = 'https://mtsgi.github.io';
export const DEFAULT_LOCAL_BASE_PATH = '/';
export const DEFAULT_PAGES_BASE_PATH = '/gradator2/';
export const DEFAULT_DOCS_BASE_PATH = '/gradator2/docs/';
export const GITHUB_REPO_URL = 'https://github.com/mtsgi/gradator2';

export type SiteConfigMode = 'pages' | 'docs' | 'web';

export interface GradatorSiteConfig {
  readonly siteOrigin: string;
  readonly basePath: string;
  readonly basePathNoTrailing: string;
  readonly docsBasePath: string;
  readonly docsBaseNoTrailing: string;
  readonly editorUrl: string;
  readonly docsUrl: string;
  readonly docsUrlNoTrailing: string;
  readonly docsEnUrl: string;
  readonly docsEditorGuideUrl: string;
  readonly docsApiReferenceUrl: string;
  readonly docsPlaygroundUrl: string;
  readonly githubRepoUrl: string;
}

export interface ResolveSiteConfigOptions {
  readonly mode: SiteConfigMode;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

/**
 * サイト Origin（スキーム + ホスト + 任意ポート）を正規化します。
 * パス・クエリ・ハッシュ・資格情報・不正スキーム・空文字は明示エラーにします。
 */
export function normalizeSiteOrigin(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '') {
    throw new Error('Site origin must not be empty.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid site origin URL: "${raw}"`);
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Site origin must use http or https protocol: "${raw}"`);
  }

  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error(`Site origin must not include credentials: "${raw}"`);
  }

  if (parsed.pathname !== '' && parsed.pathname !== '/') {
    throw new Error(
      `Site origin must not include a path segment ("${parsed.pathname}"): "${raw}". Use GRADATOR_BASE_PATH for subpaths.`,
    );
  }

  if (parsed.search !== '' || parsed.hash !== '') {
    throw new Error(`Site origin must not include query or hash: "${raw}"`);
  }

  return parsed.origin;
}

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
 * 正規化済みベースパスから末尾スラッシュを除去した形式（Blume `deployment.base` / URL 結合用）を返します。
 * ルート `'/'` は空文字 `''` を返します。
 */
export function stripTrailingSlash(normalizedBasePath: string): string {
  return normalizedBasePath === '/' ? '' : normalizedBasePath.slice(0, -1);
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

/**
 * Editor のベースパスから Docs のベースパス（`${basePath}docs/` および末尾スラッシュなし形式）を導出します。
 */
export function deriveDocsBasePath(editorBasePath: string): {
  readonly withTrailing: string;
  readonly withoutTrailing: string;
} {
  const normalizedEditor = normalizeBasePath(editorBasePath);
  const withTrailing = `${normalizedEditor}docs/`;
  return {
    withTrailing,
    withoutTrailing: stripTrailingSlash(withTrailing),
  };
}

/**
 * Docs のベースパス（例: `/gradator2/docs/` や `/docs/`）から対応する Editor のベースパスを導出します。
 */
export function deriveEditorBasePathFromDocsBase(docsBasePath: string): string {
  const normalizedDocs = normalizeBasePath(docsBasePath);
  if (normalizedDocs === '/docs/') {
    return '/';
  }
  if (normalizedDocs.endsWith('/docs/')) {
    return normalizedDocs.slice(0, -'docs/'.length);
  }
  return DEFAULT_LOCAL_BASE_PATH;
}

function buildSiteConfig(
  siteOrigin: string,
  basePath: string,
  docsBasePath: string,
): GradatorSiteConfig {
  const basePathNoTrailing = stripTrailingSlash(basePath);
  const docsBaseNoTrailing = stripTrailingSlash(docsBasePath);
  const editorUrl = `${siteOrigin}${basePath}`;
  const docsUrl = `${siteOrigin}${docsBasePath}`;
  const docsUrlNoTrailing = `${siteOrigin}${docsBaseNoTrailing}`;

  return {
    siteOrigin,
    basePath,
    basePathNoTrailing,
    docsBasePath,
    docsBaseNoTrailing,
    editorUrl,
    docsUrl,
    docsUrlNoTrailing,
    docsEnUrl: `${docsUrl}en/`,
    docsEditorGuideUrl: `${docsUrl}editor-guide/`,
    docsApiReferenceUrl: `${docsUrl}api-reference/`,
    docsPlaygroundUrl: `${docsUrl}playground/`,
    githubRepoUrl: GITHUB_REPO_URL,
  };
}

/**
 * Origin と Base Path の共通環境変数および既存 Docs 互換環境変数から、
 * Editor / Docs の公開 URL 一式を導出します。
 *
 * 優先順位と矛盾検証:
 * - 共通変数: `GRADATOR_SITE_ORIGIN`, `GRADATOR_BASE_PATH`
 * - 既存 Docs 互換変数: `GRADATOR_DOCS_SITE`, `GRADATOR_DOCS_BASE`
 * - 両方が指定されて値が矛盾する場合は明示的に例外を送出します。
 */
export function resolveSiteConfig(options: ResolveSiteConfigOptions): GradatorSiteConfig {
  const env = options.env ?? {};
  const rawOrigin = env.GRADATOR_SITE_ORIGIN;
  const rawBase = env.GRADATOR_BASE_PATH;
  const rawDocsSite = env.GRADATOR_DOCS_SITE;
  const rawDocsBase = env.GRADATOR_DOCS_BASE;

  const normalizedSharedOrigin =
    rawOrigin !== undefined ? normalizeSiteOrigin(rawOrigin) : undefined;
  const normalizedDocsOrigin =
    rawDocsSite !== undefined ? normalizeSiteOrigin(rawDocsSite) : undefined;

  if (
    normalizedSharedOrigin !== undefined &&
    normalizedDocsOrigin !== undefined &&
    normalizedSharedOrigin !== normalizedDocsOrigin
  ) {
    throw new Error(
      `Conflicting origin environment variables: GRADATOR_SITE_ORIGIN="${normalizedSharedOrigin}" vs GRADATOR_DOCS_SITE="${normalizedDocsOrigin}".`,
    );
  }

  if (options.mode === 'pages') {
    const siteOrigin = normalizedSharedOrigin ?? DEFAULT_SITE_ORIGIN;
    if (normalizedDocsOrigin !== undefined && normalizedDocsOrigin !== siteOrigin) {
      throw new Error(
        `Conflicting origin in pages mode: resolved origin "${siteOrigin}" vs GRADATOR_DOCS_SITE="${normalizedDocsOrigin}".`,
      );
    }

    const basePath = resolveBasePath(rawBase, DEFAULT_PAGES_BASE_PATH);
    const derivedDocs = deriveDocsBasePath(basePath);

    if (rawDocsBase !== undefined) {
      const normalizedExplicitDocsBase = normalizeBasePath(rawDocsBase);
      if (normalizedExplicitDocsBase !== derivedDocs.withTrailing) {
        throw new Error(
          `Conflicting base path in pages mode: GRADATOR_BASE_PATH="${basePath}" expects docs base "${derivedDocs.withTrailing}", but GRADATOR_DOCS_BASE resolved to "${normalizedExplicitDocsBase}".`,
        );
      }
    }

    return buildSiteConfig(siteOrigin, basePath, derivedDocs.withTrailing);
  }

  if (options.mode === 'docs') {
    const siteOrigin = normalizedSharedOrigin ?? normalizedDocsOrigin ?? DEFAULT_SITE_ORIGIN;

    if (rawBase !== undefined) {
      const basePath = normalizeBasePath(rawBase);
      const derivedDocs = deriveDocsBasePath(basePath);
      if (rawDocsBase !== undefined) {
        const normalizedExplicitDocsBase = normalizeBasePath(rawDocsBase);
        if (normalizedExplicitDocsBase !== derivedDocs.withTrailing) {
          throw new Error(
            `Conflicting base paths: GRADATOR_BASE_PATH="${basePath}" derives docs base "${derivedDocs.withTrailing}", but GRADATOR_DOCS_BASE resolved to "${normalizedExplicitDocsBase}".`,
          );
        }
      }
      return buildSiteConfig(siteOrigin, basePath, derivedDocs.withTrailing);
    }

    if (rawDocsBase !== undefined) {
      const docsBasePath = normalizeBasePath(rawDocsBase);
      const editorBasePath = deriveEditorBasePathFromDocsBase(docsBasePath);
      return buildSiteConfig(siteOrigin, editorBasePath, docsBasePath);
    }

    return buildSiteConfig(siteOrigin, DEFAULT_PAGES_BASE_PATH, DEFAULT_DOCS_BASE_PATH);
  }

  // options.mode === 'web'
  const siteOrigin = normalizedSharedOrigin ?? normalizedDocsOrigin ?? DEFAULT_SITE_ORIGIN;
  const basePath = resolveBasePath(rawBase, DEFAULT_LOCAL_BASE_PATH);

  if (rawBase !== undefined) {
    const derivedDocs = deriveDocsBasePath(basePath);
    if (rawDocsBase !== undefined) {
      const normalizedExplicitDocsBase = normalizeBasePath(rawDocsBase);
      if (normalizedExplicitDocsBase !== derivedDocs.withTrailing) {
        throw new Error(
          `Conflicting base paths in web mode: GRADATOR_BASE_PATH="${basePath}" derives docs base "${derivedDocs.withTrailing}", but GRADATOR_DOCS_BASE resolved to "${normalizedExplicitDocsBase}".`,
        );
      }
    }
    return buildSiteConfig(siteOrigin, basePath, derivedDocs.withTrailing);
  }

  const docsBasePath =
    rawDocsBase !== undefined ? normalizeBasePath(rawDocsBase) : DEFAULT_DOCS_BASE_PATH;
  return buildSiteConfig(siteOrigin, basePath, docsBasePath);
}
