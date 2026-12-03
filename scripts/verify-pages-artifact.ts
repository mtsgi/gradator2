import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PAGES_BASE_PATH, resolveBasePath } from '../apps/web/src/lib/base-path.ts';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const PAGES_DIST_DIR = path.join(REPO_ROOT, 'dist-pages');

const TEXT_EXTENSIONS = new Set(['.html', '.js', '.mjs', '.css', '.map', '.json', '.svg', '.txt']);

const FORBIDDEN_HARNESS_FILENAME_PATTERNS: readonly RegExp[] = [/UiFoundationHarness/i, /harness/i];

const FORBIDDEN_HARNESS_CONTENT_MARKERS: readonly string[] = [
  'UiFoundationHarness',
  'ui-foundation',
  'disabled-check-section',
  'dialog-declaration',
  'commit-count',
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

function assertLocalAssetUnderBase(assetUrl: string, basePath: string, kind: string): void {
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

  const diskPath = path.resolve(PAGES_DIST_DIR, relativeAssetPath);
  if (diskPath !== PAGES_DIST_DIR && !diskPath.startsWith(`${PAGES_DIST_DIR}${path.sep}`)) {
    throw new Error(`[verify:pages] ${kind} URL "${assetUrl}" resolves outside ${PAGES_DIST_DIR}.`);
  }

  if (!existsSync(diskPath) || !statSync(diskPath).isFile()) {
    throw new Error(
      `[verify:pages] Referenced ${kind} file not found in artifact: ${assetUrl} -> ${diskPath}`,
    );
  }
}

function main(): void {
  const basePath = resolveBasePath(process.env.GRADATOR_BASE_PATH, DEFAULT_PAGES_BASE_PATH);

  if (!existsSync(PAGES_DIST_DIR)) {
    throw new Error(
      `[verify:pages] Pages artifact directory not found at ${PAGES_DIST_DIR}. Run "npm run build:pages" first.`,
    );
  }

  const indexHtmlPath = path.join(PAGES_DIST_DIR, 'index.html');
  if (!existsSync(indexHtmlPath)) {
    throw new Error(`[verify:pages] Missing entry HTML at ${indexHtmlPath}.`);
  }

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
    assertLocalAssetUnderBase(scriptUrl, basePath, 'script');
  }
  for (const stylesheetUrl of stylesheets) {
    assertLocalAssetUnderBase(stylesheetUrl, basePath, 'stylesheet');
  }
  for (const iconUrl of icons) {
    assertLocalAssetUnderBase(iconUrl, basePath, 'icon');
  }

  const allFiles = collectFilesRecursively(PAGES_DIST_DIR);
  for (const filePath of allFiles) {
    const relativePath = path.relative(PAGES_DIST_DIR, filePath);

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
    for (const marker of FORBIDDEN_HARNESS_CONTENT_MARKERS) {
      if (content.includes(marker)) {
        throw new Error(
          `[verify:pages] DEV-only harness marker "${marker}" leaked into production file: ${relativePath}`,
        );
      }
    }
  }

  console.log(
    `[verify:pages] OK (base: "${basePath}", scripts: ${scripts.length}, stylesheets: ${stylesheets.length}, icons: ${icons.length}, files scanned: ${allFiles.length}, DEV harness excluded)`,
  );
}

main();
