import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DOCS_DIR = path.resolve(SCRIPT_DIR, '..');
const DIST_DIR = path.join(DOCS_DIR, 'dist');

const DEFAULT_SITE = 'https://mtsgi.github.io';
const DEFAULT_BASE = '/gradator2/docs';

function normalizeBaseWithoutTrailing(raw: string | undefined): string {
  const value = (raw ?? DEFAULT_BASE).trim();
  if (!value || value === '/') {
    return '';
  }
  const withLeading = value.startsWith('/') ? value : `/${value}`;
  return withLeading.endsWith('/') ? withLeading.slice(0, -1) : withLeading;
}

const EXPECTED_ROUTE_SLUGS: readonly string[] = [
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

const REQUIRED_AI_ARTIFACTS: readonly string[] = [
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

const FORBIDDEN_MARKERS: readonly string[] = [
  'UiFoundationHarness',
  'ui-foundation',
  'disabled-check-section',
  'http://localhost:',
  'http://127.0.0.1:',
  'GH_TOKEN',
  'AI_GATEWAY_API_KEY',
];

function collectFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(full));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

function assertFileExists(relPath: string): string {
  const full = path.join(DIST_DIR, relPath);
  if (!existsSync(full) || !statSync(full).isFile()) {
    throw new Error(`[verify:docs] Missing expected artifact file: ${relPath}`);
  }
  return full;
}

function main(): void {
  if (!existsSync(DIST_DIR)) {
    throw new Error(
      `[verify:docs] Docs build output not found at ${DIST_DIR}. Run "npm run build:docs" first.`,
    );
  }

  const site = (process.env.GRADATOR_DOCS_SITE?.trim() || DEFAULT_SITE).replace(/\/+$/, '');
  const baseNoTrailing = normalizeBaseWithoutTrailing(process.env.GRADATOR_DOCS_BASE);
  const basePrefix = baseNoTrailing === '' ? '/' : `${baseNoTrailing}/`;
  const expectedBaseUrl = `${site}${baseNoTrailing}`;

  // 1. Verify 1:1 Japanese and English HTML + .md mirrors for every expected route
  for (const slug of EXPECTED_ROUTE_SLUGS) {
    const jaHtml = slug === '' ? 'index.html' : path.join(slug, 'index.html');
    const enHtml =
      slug === '' ? path.join('en', 'index.html') : path.join('en', slug, 'index.html');
    const jaMd = slug === '' ? 'index.md' : `${slug}.md`;
    const enMd = slug === '' ? 'en.md' : path.join('en', `${slug}.md`);

    assertFileExists(jaHtml);
    assertFileExists(enHtml);
    assertFileExists(jaMd);
    assertFileExists(enMd);
  }

  // 2. Verify all required AI static artifacts exist
  for (const artifact of REQUIRED_AI_ARTIFACTS) {
    assertFileExists(artifact);
  }

  // 3. Verify llms.txt & llms-full.txt bilingual content, subpath URLs, and dev/unreleased notices
  const llmsTxt = readFileSync(path.join(DIST_DIR, 'llms.txt'), 'utf8');
  const llmsFull = readFileSync(path.join(DIST_DIR, 'llms-full.txt'), 'utf8');

  if (!llmsTxt.includes(expectedBaseUrl)) {
    throw new Error(
      `[verify:docs] llms.txt does not contain expected base URL "${expectedBaseUrl}".`,
    );
  }
  if (!llmsTxt.includes(`${expectedBaseUrl}/en`) || !llmsTxt.includes('Gradator 2 ドキュメント')) {
    throw new Error('[verify:docs] llms.txt is missing Japanese or English entries.');
  }
  if (!llmsTxt.includes('@gradator/core') || !llmsTxt.includes('@gradator/css')) {
    throw new Error('[verify:docs] llms.txt is missing package context.');
  }
  if (!llmsFull.includes('runQuickstart') || !llmsFull.includes('UNSUPPORTED_SYNTAX')) {
    throw new Error(
      '[verify:docs] llms-full.txt is missing expanded examples or compatibility details.',
    );
  }

  // 4. Verify static JSON API & OpenAPI & agent-readability.json
  const pagesJson = JSON.parse(
    readFileSync(path.join(DIST_DIR, 'api/docs/pages.json'), 'utf8'),
  ) as {
    readonly count: number;
    readonly pages: readonly {
      readonly locale: string;
      readonly url: string;
      readonly json: string;
      readonly markdownUrl: string;
    }[];
  };

  const jaPages = pagesJson.pages.filter((p) => p.locale === 'ja');
  const enPages = pagesJson.pages.filter((p) => p.locale === 'en');
  if (
    jaPages.length !== EXPECTED_ROUTE_SLUGS.length ||
    enPages.length !== EXPECTED_ROUTE_SLUGS.length
  ) {
    throw new Error(
      `[verify:docs] Expected ${String(EXPECTED_ROUTE_SLUGS.length)} ja and ${String(EXPECTED_ROUTE_SLUGS.length)} en pages in api/docs/pages.json, got ja=${String(jaPages.length)}, en=${String(enPages.length)}.`,
    );
  }
  for (const page of pagesJson.pages) {
    if (!page.url.startsWith(expectedBaseUrl) || !page.markdownUrl.startsWith(expectedBaseUrl)) {
      throw new Error(
        `[verify:docs] Page URL in pages.json does not match base "${expectedBaseUrl}": ${page.url}`,
      );
    }
  }

  const openapi = JSON.parse(readFileSync(path.join(DIST_DIR, 'openapi.json'), 'utf8')) as {
    readonly openapi?: string;
    readonly paths?: Record<string, unknown>;
  };
  if (
    !openapi.openapi?.startsWith('3.1') ||
    !openapi.paths ||
    Object.keys(openapi.paths).length === 0
  ) {
    throw new Error('[verify:docs] openapi.json is missing expected OpenAPI 3.1 schema.');
  }

  const readability = JSON.parse(
    readFileSync(path.join(DIST_DIR, 'agent-readability.json'), 'utf8'),
  ) as {
    readonly artifacts?: { readonly llmsTxt?: string; readonly llmsFullTxt?: string };
  };
  if (
    readability.artifacts?.llmsTxt !== `${expectedBaseUrl}/llms.txt` ||
    readability.artifacts?.llmsFullTxt !== `${expectedBaseUrl}/llms-full.txt`
  ) {
    throw new Error(
      '[verify:docs] agent-readability.json artifact URLs do not match expected base URL.',
    );
  }

  // 5. Verify Orama search index contains both ja and en records
  const searchRecords = JSON.parse(
    readFileSync(path.join(DIST_DIR, 'blume-search.json'), 'utf8'),
  ) as readonly { readonly locale?: string; readonly title?: string }[];
  const searchJa = searchRecords.filter((r) => r.locale === 'ja');
  const searchEn = searchRecords.filter((r) => r.locale === 'en');
  if (
    searchJa.length < EXPECTED_ROUTE_SLUGS.length ||
    searchEn.length < EXPECTED_ROUTE_SLUGS.length
  ) {
    throw new Error(
      `[verify:docs] blume-search.json incomplete: ja=${String(searchJa.length)}, en=${String(searchEn.length)}.`,
    );
  }

  // 6. Verify HTML asset references stay under basePrefix and no forbidden markers leaked
  const indexHtml = readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8');
  for (const match of indexHtml.matchAll(/\b(?:src|href)="(\/[^"]+)"/g)) {
    const url = match[1] ?? '';
    if (url.startsWith('//')) {
      continue;
    }
    if (baseNoTrailing !== '' && url !== baseNoTrailing && !url.startsWith(basePrefix)) {
      throw new Error(
        `[verify:docs] Root-relative asset/link "${url}" in index.html escapes configured base "${basePrefix}".`,
      );
    }
  }

  const allFiles = collectFiles(DIST_DIR);
  const textExts = new Set(['.html', '.md', '.mdx', '.txt', '.json', '.xml']);
  for (const filePath of allFiles) {
    const ext = path.extname(filePath).toLowerCase();
    if (!textExts.has(ext)) {
      continue;
    }
    const content = readFileSync(filePath, 'utf8');
    for (const marker of FORBIDDEN_MARKERS) {
      if (content.includes(marker)) {
        throw new Error(
          `[verify:docs] Forbidden marker "${marker}" found in built file: ${path.relative(DIST_DIR, filePath)}`,
        );
      }
    }
  }

  console.log(
    `[verify:docs] OK (base: "${basePrefix}", pages: ${String(jaPages.length)} ja + ${String(enPages.length)} en, AI artifacts: ${String(REQUIRED_AI_ARTIFACTS.length)}, files scanned: ${String(allFiles.length)})`,
  );
}

main();
