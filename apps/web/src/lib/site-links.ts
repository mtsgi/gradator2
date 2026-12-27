import {
  formatPublishModeLabel,
  formatShortCommitTag,
  type GradatorBuildInfo,
} from '../../../../scripts/lib/build-info-types.ts';
import {
  DEFAULT_DOCS_BASE_PATH,
  DEFAULT_SITE_ORIGIN,
  GITHUB_REPO_URL,
  normalizeBasePath,
  type GradatorSiteConfig,
} from '../../../../scripts/lib/site-config.ts';

export interface EditorDocsLinks {
  readonly documentation: string;
  readonly editorGuide: string;
  readonly apiReference: string;
  readonly playground: string;
  readonly githubRepo: string;
}

export interface ResolveEditorDocsLinksOptions {
  readonly isProd: boolean;
  readonly baseUrl: string;
  readonly configuredDocsUrl: string;
  readonly devDocsUrlOverride?: string;
  readonly githubRepoUrl?: string;
}

function ensureTrailingSlash(urlOrPath: string): string {
  return urlOrPath.endsWith('/') ? urlOrPath : `${urlOrPath}/`;
}

/**
 * Editor から Docs への相互リンク先を解決します。
 * - 本番 / Pages ビルド（`isProd === true`）: 同一オリジン配下の `${basePath}docs/...` を参照し、
 *   プロジェクトサイト（`/gradator2/`）、将来の独自ドメイン（`/`）、ローカル `preview:pages` のすべてで機能させます。
 * - ローカル開発（`isProd === false`, `npm run dev`）: `apps/docs` が同居しないため、
 *   明示的な `VITE_GRADATOR_DOCS_URL` があればそれを、未指定時は設定済み公開 Docs URL を参照します。
 */
export function resolveEditorDocsLinks(options: ResolveEditorDocsLinksOptions): EditorDocsLinks {
  const githubRepo = options.githubRepoUrl ?? GITHUB_REPO_URL;

  let docsRoot: string;
  if (options.isProd) {
    const normalizedBase = normalizeBasePath(options.baseUrl);
    docsRoot = `${normalizedBase}docs/`;
  } else {
    const override = options.devDocsUrlOverride?.trim();
    docsRoot = ensureTrailingSlash(
      override && override.length > 0 ? override : options.configuredDocsUrl,
    );
  }

  return {
    documentation: docsRoot,
    editorGuide: `${docsRoot}editor-guide/`,
    apiReference: `${docsRoot}api-reference/`,
    playground: `${docsRoot}playground/`,
    githubRepo,
  };
}

const FALLBACK_SITE_CONFIG: GradatorSiteConfig = {
  siteOrigin: DEFAULT_SITE_ORIGIN,
  basePath: '/',
  basePathNoTrailing: '',
  docsBasePath: DEFAULT_DOCS_BASE_PATH,
  docsBaseNoTrailing: '/gradator2/docs',
  editorUrl: `${DEFAULT_SITE_ORIGIN}/gradator2/`,
  docsUrl: `${DEFAULT_SITE_ORIGIN}${DEFAULT_DOCS_BASE_PATH}`,
  docsUrlNoTrailing: `${DEFAULT_SITE_ORIGIN}/gradator2/docs`,
  docsEnUrl: `${DEFAULT_SITE_ORIGIN}${DEFAULT_DOCS_BASE_PATH}en/`,
  docsEditorGuideUrl: `${DEFAULT_SITE_ORIGIN}${DEFAULT_DOCS_BASE_PATH}editor-guide/`,
  docsApiReferenceUrl: `${DEFAULT_SITE_ORIGIN}${DEFAULT_DOCS_BASE_PATH}api-reference/`,
  docsPlaygroundUrl: `${DEFAULT_SITE_ORIGIN}${DEFAULT_DOCS_BASE_PATH}playground/`,
  githubRepoUrl: GITHUB_REPO_URL,
};

const FALLBACK_BUILD_INFO: GradatorBuildInfo = {
  schemaVersion: 1,
  commitSha: '0000000000000000000000000000000000000000',
  shortSha: '0000000',
  commitUrl: `${GITHUB_REPO_URL}/commit/0000000000000000000000000000000000000000`,
  dirty: true,
  builtAt: '1970-01-01T00:00:00.000Z',
  releaseStatus: 'development',
  npmPublished: false,
  publishMode: 'local',
  targetRef: 'local',
  packages: {
    core: '0.1.0',
    css: '0.1.0',
    web: '0.1.0',
    docs: '0.1.0',
  },
  site: {
    origin: FALLBACK_SITE_CONFIG.siteOrigin,
    basePath: FALLBACK_SITE_CONFIG.basePath,
    editorUrl: FALLBACK_SITE_CONFIG.editorUrl,
    docsUrl: FALLBACK_SITE_CONFIG.docsUrl,
  },
};

export const EDITOR_SITE_CONFIG: GradatorSiteConfig =
  typeof __GRADATOR_SITE_CONFIG__ !== 'undefined' ? __GRADATOR_SITE_CONFIG__ : FALLBACK_SITE_CONFIG;

export const EDITOR_BUILD_INFO: GradatorBuildInfo =
  typeof __GRADATOR_BUILD_INFO__ !== 'undefined' ? __GRADATOR_BUILD_INFO__ : FALLBACK_BUILD_INFO;

export const EDITOR_DOCS_LINKS: EditorDocsLinks = resolveEditorDocsLinks({
  isProd: import.meta.env.PROD,
  baseUrl: import.meta.env.BASE_URL ?? '/',
  configuredDocsUrl: EDITOR_SITE_CONFIG.docsUrl,
  devDocsUrlOverride: import.meta.env.VITE_GRADATOR_DOCS_URL,
  githubRepoUrl: EDITOR_SITE_CONFIG.githubRepoUrl,
});

export const EDITOR_BUILD_SUMMARY = {
  shortCommitTag: formatShortCommitTag(EDITOR_BUILD_INFO),
  publishModeLabel: formatPublishModeLabel(EDITOR_BUILD_INFO.publishMode, 'ja'),
  coreVersion: `@gradator/core@${EDITOR_BUILD_INFO.packages.core}`,
  cssVersion: `@gradator/css@${EDITOR_BUILD_INFO.packages.css}`,
  devNotice: '開発版・npm 未公開',
} as const;
