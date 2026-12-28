import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateBuildInfo, type GradatorBuildInfo } from './lib/build-info-types.ts';
import { readWorkspacePackageVersions } from './lib/build-info.ts';
import { resolveSiteConfig, type GradatorSiteConfig } from './lib/site-config.ts';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const DEFAULT_PAGES_DIST_DIR = path.join(REPO_ROOT, 'dist-pages');

const TEXT_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.map',
  '.json',
  '.svg',
  '.txt',
  '.md',
  '.mdx',
  '.xml',
]);

const FORBIDDEN_HARNESS_FILENAME_PATTERNS: readonly RegExp[] = [/UiFoundationHarness/i, /harness/i];

const FORBIDDEN_HARNESS_CONTENT_MARKERS: readonly string[] = [
  'UiFoundationHarness',
  'ui-foundation',
  'disabled-check-section',
  'dialog-declaration',
  'commit-count',
];

const FORBIDDEN_LEAK_MARKERS: readonly string[] = [
  'http://localhost:',
  'http://127.0.0.1:',
  'GH_TOKEN',
  'AI_GATEWAY_API_KEY',
];

const FORBIDDEN_ROOT_DUPLICATE_PATHS: readonly string[] = [
  'llms-full.txt',
  'openapi.json',
  'agent-readability.json',
  'skill.md',
  'api/docs/pages.json',
  '.well-known',
];

const FORBIDDEN_INTERNAL_PATHS: readonly string[] = [
  '.git',
  '.github',
  'docs/architecture.md',
  'docs/deployment.md',
  'README.md',
];

export const EXPECTED_DOCS_ROUTE_SLUGS: readonly string[] = [
  '',
  'getting-started',
  'getting-started/quickstart',
  'editor-guide',
  'editor-guide/gradient-types',
  'editor-guide/presets-and-import',
  'concepts',
  'concepts/data-model',
  'concepts/immutability-and-validation',
  'guides',
  'guides/creating-and-editing',
  'guides/validation-and-normalization',
  'guides/serialization-and-parsing',
  'examples',
  'playground',
  'api-reference',
  'api-reference/core',
  'api-reference/css',
  'compatibility',
];

export const REQUIRED_DOCS_AI_ARTIFACTS: readonly string[] = [
  'llms.txt',
  'llms-full.txt',
  'index.md',
  'en.md',
  'api/docs/pages.json',
  'api/docs/navigation.json',
  'openapi.json',
  'agent-readability.json',
  'skill.md',
  '.well-known/agent-skills/index.json',
  '.well-known/api-catalog',
  '.well-known/ai-catalog.json',
  '.well-known/ard.json',
  'sitemap.xml',
  'robots.txt',
  'blume-search.json',
];

function collectFilesRecursively(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursively(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

function assertFileExists(baseDir: string, relPath: string, context: string): string {
  const fullPath = path.join(baseDir, relPath);
  if (!existsSync(fullPath) || !statSync(fullPath).isFile()) {
    throw new Error(`[verify:pages] Missing expected ${context} file: ${relPath}`);
  }
  return fullPath;
}

function extractHtmlAssetUrls(html: string): {
  readonly scripts: string[];
  readonly stylesheets: string[];
  readonly icons: string[];
} {
  const scripts: string[] = [];
  const stylesheets: string[] = [];
  const icons: string[] = [];

  for (const match of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/gi)) {
    const src = match[1];
    if (src) {
      scripts.push(src);
    }
  }

  for (const match of html.matchAll(/<link\b([^>]*)>/gi)) {
    const attrs = match[1] ?? '';
    const relMatch = attrs.match(/\brel="([^"]+)"/i);
    const hrefMatch = attrs.match(/\bhref="([^"]+)"/i);
    const rel = relMatch?.[1]?.toLowerCase() ?? '';
    const href = hrefMatch?.[1];
    if (!href) {
      continue;
    }
    if (rel.split(/\s+/).includes('stylesheet')) {
      stylesheets.push(href);
    } else if (rel.split(/\s+/).includes('icon')) {
      icons.push(href);
    }
  }

  return { scripts, stylesheets, icons };
}

function assertLocalAssetUnderBase(
  pagesDistDir: string,
  assetUrl: string,
  basePath: string,
  kind: string,
): void {
  if (/^(?:[a-zA-Z][a-zA-Z\d+.-]*:|\/\/)/.test(assetUrl)) {
    return;
  }

  if (!assetUrl.startsWith(basePath)) {
    throw new Error(
      `[verify:pages] ${kind} URL "${assetUrl}" does not start with expected base "${basePath}".`,
    );
  }

  const relativeAssetPath = assetUrl.slice(basePath.length);
  if (relativeAssetPath.length === 0 || relativeAssetPath.startsWith('/')) {
    throw new Error(`[verify:pages] Invalid ${kind} URL "${assetUrl}" for base "${basePath}".`);
  }

  const diskPath = path.resolve(pagesDistDir, relativeAssetPath);
  if (diskPath !== pagesDistDir && !diskPath.startsWith(`${pagesDistDir}${path.sep}`)) {
    throw new Error(`[verify:pages] ${kind} URL "${assetUrl}" resolves outside ${pagesDistDir}.`);
  }

  if (!existsSync(diskPath) || !statSync(diskPath).isFile()) {
    throw new Error(
      `[verify:pages] Referenced ${kind} file not found in artifact: ${assetUrl} -> ${diskPath}`,
    );
  }
}

function verifyBuildInfo(
  pagesDistDir: string,
  site: GradatorSiteConfig,
  env: Readonly<Record<string, string | undefined>>,
): GradatorBuildInfo {
  const buildInfoPath = assertFileExists(pagesDistDir, 'build-info.json', 'root metadata');
  const raw = readFileSync(buildInfoPath, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`[verify:pages] Failed to parse build-info.json: ${message}`);
  }

  const buildInfo = validateBuildInfo(parsed, 'dist-pages/build-info.json');

  if (
    buildInfo.site.origin !== site.siteOrigin ||
    buildInfo.site.basePath !== site.basePath ||
    buildInfo.site.editorUrl !== site.editorUrl ||
    buildInfo.site.docsUrl !== site.docsUrl
  ) {
    throw new Error(
      `[verify:pages] build-info.json site config (${JSON.stringify(buildInfo.site)}) does not match expected site config (${site.editorUrl}, ${site.docsUrl}).`,
    );
  }

  const expectedPackages = readWorkspacePackageVersions(REPO_ROOT);
  if (
    buildInfo.packages.core !== expectedPackages.core ||
    buildInfo.packages.css !== expectedPackages.css ||
    buildInfo.packages.web !== expectedPackages.web ||
    buildInfo.packages.docs !== expectedPackages.docs
  ) {
    throw new Error(
      `[verify:pages] build-info.json package versions (${JSON.stringify(buildInfo.packages)}) do not match workspace versions (${JSON.stringify(expectedPackages)}).`,
    );
  }

  const expectedSha = env.GRADATOR_COMMIT_SHA?.trim();
  if (expectedSha && buildInfo.commitSha !== expectedSha) {
    throw new Error(
      `[verify:pages] build-info.json commitSha (${buildInfo.commitSha}) does not match expected GRADATOR_COMMIT_SHA (${expectedSha}).`,
    );
  }

  if (env.GRADATOR_REQUIRE_CLEAN_WORKTREE === '1' && buildInfo.dirty) {
    throw new Error(
      '[verify:pages] Publishable artifact build-info.json reports dirty=true. Refusing verification.',
    );
  }

  return buildInfo;
}

function verifyRootLlmsTxt(
  pagesDistDir: string,
  site: GradatorSiteConfig,
  buildInfo: GradatorBuildInfo,
): void {
  const rootLlmsPath = assertFileExists(pagesDistDir, 'llms.txt', 'root AI guide');
  const rootLlms = readFileSync(rootLlmsPath, 'utf8');

  const requiredSnippets = [
    site.editorUrl,
    site.docsUrl,
    site.docsEnUrl,
    `${site.docsUrl}llms.txt`,
    `${site.docsUrl}llms-full.txt`,
    `${site.docsUrl}api/docs/pages.json`,
    `${site.docsUrl}openapi.json`,
    `${site.docsUrl}agent-readability.json`,
    `${site.docsUrl}skill.md`,
    `${site.docsUrl}.well-known/agent-skills/index.json`,
    buildInfo.commitUrl,
    'NOT yet published on npm',
  ];

  for (const snippet of requiredSnippets) {
    if (!rootLlms.includes(snippet)) {
      throw new Error(`[verify:pages] Root llms.txt is missing expected reference: "${snippet}"`);
    }
  }

  // Ensure full corpus / JSON API / OpenAPI / .well-known are NOT duplicated at project root (Q4).
  for (const forbiddenDuplicate of FORBIDDEN_ROOT_DUPLICATE_PATHS) {
    const candidate = path.join(pagesDistDir, forbiddenDuplicate);
    if (existsSync(candidate)) {
      throw new Error(
        `[verify:pages] AI artifact "${forbiddenDuplicate}" must remain under docs/ only, not duplicated at project root.`,
      );
    }
  }
}

function verifyCustom404(pagesDistDir: string, site: GradatorSiteConfig): void {
  const html404Path = assertFileExists(pagesDistDir, '404.html', 'custom 404');
  const html = readFileSync(html404Path, 'utf8');

  if (!html.includes('ページが見つかりません') || !html.includes('Page Not Found')) {
    throw new Error('[verify:pages] Custom 404.html must include both Japanese and English text.');
  }

  if (!html.includes(`href="${site.basePath}"`)) {
    throw new Error(
      `[verify:pages] Custom 404.html is missing Editor return link for base "${site.basePath}".`,
    );
  }

  if (
    !html.includes(`href="${site.docsBasePath}"`) ||
    !html.includes(`href="${site.docsBasePath}en/"`)
  ) {
    throw new Error(
      `[verify:pages] Custom 404.html is missing Docs JA/EN return links for "${site.docsBasePath}".`,
    );
  }

  if (/http-equiv=["']?refresh/i.test(html) || /window\.location|location\.replace/i.test(html)) {
    throw new Error(
      '[verify:pages] Custom 404.html must NOT redirect unconditionally to Editor/SPA.',
    );
  }
}

function verifyDocsSubtree(
  pagesDistDir: string,
  site: GradatorSiteConfig,
  buildInfo: GradatorBuildInfo,
): { readonly jaCount: number; readonly enCount: number } {
  const docsDir = path.join(pagesDistDir, 'docs');
  if (!existsSync(docsDir) || !statSync(docsDir).isDirectory()) {
    throw new Error(`[verify:pages] Missing integrated docs/ directory at ${docsDir}.`);
  }

  // 1. Verify all 38 JA + EN HTML pages and .md mirrors
  for (const slug of EXPECTED_DOCS_ROUTE_SLUGS) {
    const jaHtml = slug === '' ? 'index.html' : path.join(slug, 'index.html');
    const enHtml =
      slug === '' ? path.join('en', 'index.html') : path.join('en', slug, 'index.html');
    const jaMd = slug === '' ? 'index.md' : `${slug}.md`;
    const enMd = slug === '' ? 'en.md' : path.join('en', `${slug}.md`);

    assertFileExists(docsDir, jaHtml, 'docs JA HTML');
    assertFileExists(docsDir, enHtml, 'docs EN HTML');
    assertFileExists(docsDir, jaMd, 'docs JA Markdown');
    assertFileExists(docsDir, enMd, 'docs EN Markdown');
  }

  // 2. Verify all required AI static artifacts & hidden .well-known files under docs/
  for (const artifact of REQUIRED_DOCS_AI_ARTIFACTS) {
    assertFileExists(docsDir, artifact, 'docs AI artifact');
  }

  const expectedDocsBaseUrl = site.docsUrlNoTrailing;

  const llmsTxt = readFileSync(path.join(docsDir, 'llms.txt'), 'utf8');
  const llmsFull = readFileSync(path.join(docsDir, 'llms-full.txt'), 'utf8');
  if (!llmsTxt.includes(expectedDocsBaseUrl)) {
    throw new Error(
      `[verify:pages] docs/llms.txt does not reference expected docs base URL "${expectedDocsBaseUrl}".`,
    );
  }
  if (
    !llmsTxt.includes(`${expectedDocsBaseUrl}/en`) ||
    !llmsTxt.includes('Gradator 2 ドキュメント')
  ) {
    throw new Error('[verify:pages] docs/llms.txt is missing Japanese or English entries.');
  }
  if (!llmsFull.includes('runQuickstart') || !llmsFull.includes('UNSUPPORTED_SYNTAX')) {
    throw new Error(
      '[verify:pages] docs/llms-full.txt is missing expected examples/compatibility content.',
    );
  }
  for (const rawTag of ['<EditorLink', '<BuildInfoPills', '<DocsAiPaths']) {
    if (llmsFull.includes(rawTag)) {
      throw new Error(
        `[verify:pages] docs/llms-full.txt contains un-downleveled JSX component tag "${rawTag}".`,
      );
    }
  }

  const pagesJson = JSON.parse(readFileSync(path.join(docsDir, 'api/docs/pages.json'), 'utf8')) as {
    readonly count: number;
    readonly pages: readonly {
      readonly locale: string;
      readonly url: string;
      readonly markdownUrl: string;
    }[];
  };
  const jaPages = pagesJson.pages.filter((page) => page.locale === 'ja');
  const enPages = pagesJson.pages.filter((page) => page.locale === 'en');
  if (
    jaPages.length !== EXPECTED_DOCS_ROUTE_SLUGS.length ||
    enPages.length !== EXPECTED_DOCS_ROUTE_SLUGS.length
  ) {
    throw new Error(
      `[verify:pages] Expected ${String(EXPECTED_DOCS_ROUTE_SLUGS.length)} ja + ${String(EXPECTED_DOCS_ROUTE_SLUGS.length)} en pages in docs/api/docs/pages.json, got ja=${String(jaPages.length)}, en=${String(enPages.length)}.`,
    );
  }
  for (const page of pagesJson.pages) {
    if (
      !page.url.startsWith(expectedDocsBaseUrl) ||
      !page.markdownUrl.startsWith(expectedDocsBaseUrl)
    ) {
      throw new Error(
        `[verify:pages] docs/api/docs/pages.json URL "${page.url}" does not match "${expectedDocsBaseUrl}".`,
      );
    }
  }

  const openapi = JSON.parse(readFileSync(path.join(docsDir, 'openapi.json'), 'utf8')) as {
    readonly openapi?: string;
    readonly paths?: Record<string, unknown>;
  };
  if (
    !openapi.openapi?.startsWith('3.1') ||
    !openapi.paths ||
    Object.keys(openapi.paths).length === 0
  ) {
    throw new Error('[verify:pages] docs/openapi.json is missing expected OpenAPI 3.1 schema.');
  }

  const readability = JSON.parse(
    readFileSync(path.join(docsDir, 'agent-readability.json'), 'utf8'),
  ) as {
    readonly artifacts?: { readonly llmsTxt?: string; readonly llmsFullTxt?: string };
  };
  if (
    readability.artifacts?.llmsTxt !== `${expectedDocsBaseUrl}/llms.txt` ||
    readability.artifacts?.llmsFullTxt !== `${expectedDocsBaseUrl}/llms-full.txt`
  ) {
    throw new Error(
      '[verify:pages] docs/agent-readability.json URLs do not match expected docs URL.',
    );
  }

  const sitemapXml = readFileSync(path.join(docsDir, 'sitemap.xml'), 'utf8');
  if (!sitemapXml.includes(expectedDocsBaseUrl)) {
    throw new Error(
      `[verify:pages] docs/sitemap.xml does not contain expected docs base URL "${expectedDocsBaseUrl}".`,
    );
  }

  const searchRecords = JSON.parse(
    readFileSync(path.join(docsDir, 'blume-search.json'), 'utf8'),
  ) as readonly {
    readonly locale?: string;
  }[];
  const searchJa = searchRecords.filter((record) => record.locale === 'ja');
  const searchEn = searchRecords.filter((record) => record.locale === 'en');
  if (
    searchJa.length < EXPECTED_DOCS_ROUTE_SLUGS.length ||
    searchEn.length < EXPECTED_DOCS_ROUTE_SLUGS.length
  ) {
    throw new Error(
      `[verify:pages] docs/blume-search.json incomplete: ja=${String(searchJa.length)}, en=${String(searchEn.length)}.`,
    );
  }

  // Verify Docs HTML references stay under docsBasePath, link to editorUrl, and embed buildInfo commit link
  const docsIndexHtml = readFileSync(path.join(docsDir, 'index.html'), 'utf8');
  for (const match of docsIndexHtml.matchAll(/\b(?:src|href)="(\/[^"]+)"/g)) {
    const url = match[1] ?? '';
    if (url.startsWith('//')) {
      continue;
    }
    if (url !== site.docsBaseNoTrailing && !url.startsWith(site.docsBasePath)) {
      throw new Error(
        `[verify:pages] Root-relative asset/link "${url}" in docs/index.html escapes configured docs base "${site.docsBasePath}".`,
      );
    }
  }

  if (!docsIndexHtml.includes(`href="${site.editorUrl}"`)) {
    throw new Error(
      `[verify:pages] docs/index.html is missing Editor link pointing to "${site.editorUrl}".`,
    );
  }

  if (!docsIndexHtml.includes(buildInfo.commitUrl) || !docsIndexHtml.includes(buildInfo.shortSha)) {
    throw new Error(
      `[verify:pages] docs/index.html does not reflect build-info commit "${buildInfo.shortSha}" (${buildInfo.commitUrl}).`,
    );
  }

  // Verify canonical URL in docs/index.html matches expected origin/base
  const canonicalMatch = docsIndexHtml.match(/<link\b[^>]*\brel="canonical"[^>]*\bhref="([^"]+)"/i);
  if (canonicalMatch?.[1] && !canonicalMatch[1].startsWith(expectedDocsBaseUrl)) {
    throw new Error(
      `[verify:pages] docs/index.html canonical "${canonicalMatch[1]}" does not start with "${expectedDocsBaseUrl}".`,
    );
  }

  return { jaCount: jaPages.length, enCount: enPages.length };
}

export function verifyPagesArtifact(
  pagesDistDir: string = DEFAULT_PAGES_DIST_DIR,
  env: Readonly<Record<string, string | undefined>> = process.env,
): void {
  const site = resolveSiteConfig({ mode: 'pages', env });

  if (!existsSync(pagesDistDir)) {
    throw new Error(
      `[verify:pages] Pages artifact directory not found at ${pagesDistDir}. Run "npm run build:pages" first.`,
    );
  }

  for (const forbiddenInternal of FORBIDDEN_INTERNAL_PATHS) {
    if (existsSync(path.join(pagesDistDir, forbiddenInternal))) {
      throw new Error(
        `[verify:pages] Forbidden internal repository path leaked into artifact: ${forbiddenInternal}`,
      );
    }
  }

  const indexHtmlPath = assertFileExists(pagesDistDir, 'index.html', 'Editor entry HTML');
  const html = readFileSync(indexHtmlPath, 'utf8');
  const { scripts, stylesheets, icons } = extractHtmlAssetUrls(html);

  if (scripts.length === 0) {
    throw new Error('[verify:pages] No <script src="..."> entries found in dist-pages/index.html.');
  }
  if (stylesheets.length === 0) {
    throw new Error(
      '[verify:pages] No <link rel="stylesheet" href="..."> entries found in dist-pages/index.html.',
    );
  }
  if (icons.length === 0) {
    throw new Error(
      '[verify:pages] No <link rel="icon" href="..."> entries found in dist-pages/index.html.',
    );
  }

  for (const scriptUrl of scripts) {
    assertLocalAssetUnderBase(pagesDistDir, scriptUrl, site.basePath, 'script');
  }
  for (const stylesheetUrl of stylesheets) {
    assertLocalAssetUnderBase(pagesDistDir, stylesheetUrl, site.basePath, 'stylesheet');
  }
  for (const iconUrl of icons) {
    assertLocalAssetUnderBase(pagesDistDir, iconUrl, site.basePath, 'icon');
  }

  const buildInfo = verifyBuildInfo(pagesDistDir, site, env);
  verifyRootLlmsTxt(pagesDistDir, site, buildInfo);
  verifyCustom404(pagesDistDir, site);
  const docsSummary = verifyDocsSubtree(pagesDistDir, site, buildInfo);

  // Confirm Editor JS bundle embeds the exact same commitSha as build-info.json
  let editorEmbedsBuildInfo = false;
  const allFiles = collectFilesRecursively(pagesDistDir);
  for (const filePath of allFiles) {
    const relativePath = path.relative(pagesDistDir, filePath);

    for (const pattern of FORBIDDEN_HARNESS_FILENAME_PATTERNS) {
      if (pattern.test(relativePath)) {
        throw new Error(
          `[verify:pages] DEV-only harness file leaked into production artifact: ${relativePath}`,
        );
      }
    }

    const ext = path.extname(filePath).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext)) {
      continue;
    }

    const content = readFileSync(filePath, 'utf8');
    if (
      relativePath.startsWith(`assets${path.sep}`) &&
      ext === '.js' &&
      content.includes(buildInfo.commitSha)
    ) {
      editorEmbedsBuildInfo = true;
    }

    for (const marker of FORBIDDEN_HARNESS_CONTENT_MARKERS) {
      if (content.includes(marker)) {
        throw new Error(
          `[verify:pages] DEV-only harness marker "${marker}" leaked into production file: ${relativePath}`,
        );
      }
    }

    const allowLocalhostInDocCodeExamples = relativePath.startsWith(`docs${path.sep}`);
    for (const marker of FORBIDDEN_LEAK_MARKERS) {
      if (
        allowLocalhostInDocCodeExamples &&
        (marker === 'http://localhost:' || marker === 'http://127.0.0.1:')
      ) {
        // verify-docs-artifact already enforces no localhost URLs in docs HTML/MD/JSON/XML.
        if (content.includes(marker)) {
          throw new Error(
            `[verify:pages] Forbidden marker "${marker}" found in integrated file: ${relativePath}`,
          );
        }
        continue;
      }
      if (content.includes(marker)) {
        throw new Error(
          `[verify:pages] Forbidden marker "${marker}" found in integrated file: ${relativePath}`,
        );
      }
    }
  }

  if (!editorEmbedsBuildInfo) {
    throw new Error(
      `[verify:pages] Editor JS bundle under dist-pages/assets/ does not contain expected build-info commitSha "${buildInfo.commitSha}".`,
    );
  }

  console.log(
    `[verify:pages] OK (origin: "${site.siteOrigin}", base: "${site.basePath}", docs: ${String(docsSummary.jaCount)} ja + ${String(docsSummary.enCount)} en, commit: ${buildInfo.shortSha}${buildInfo.dirty ? '-dirty' : ''}, AI artifacts: ${String(REQUIRED_DOCS_AI_ARTIFACTS.length)}, files scanned: ${String(allFiles.length)})`,
  );
}

const isDirectExecution =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  verifyPagesArtifact();
}
