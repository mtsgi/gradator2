import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateApiArtifacts, type ApiManifest } from './generate-api-docs.ts';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DOCS_DIR = path.resolve(SCRIPT_DIR, '..');
const REPO_ROOT = path.resolve(DOCS_DIR, '../..');

const CORE_DTS_PATH = path.join(REPO_ROOT, 'packages', 'core', 'dist', 'index.d.mts');
const CSS_DTS_PATH = path.join(REPO_ROOT, 'packages', 'css', 'dist', 'index.d.mts');
const CORE_MD_PATH = path.join(DOCS_DIR, 'content', '_generated', 'api-core.md');
const CSS_MD_PATH = path.join(DOCS_DIR, 'content', '_generated', 'api-css.md');
const MANIFEST_PATH = path.join(DOCS_DIR, 'src', 'generated', 'api-manifest.json');

const FORBIDDEN_INTERNAL_SOURCE_PATTERNS: readonly RegExp[] = [
  /-internal\.ts$/,
  /^parse-color\.ts$/,
  /^parse-named-colors\.ts$/,
  /^parse-position\.ts$/,
  /^parse-stops\.ts$/,
  /^parse-tokenizer\.ts$/,
  /^property-name\.ts$/,
];

/**
 * Extracts all exported top-level symbol names from a bundled tsdown `.d.mts` file.
 * Handles both `export { a, b as c }` and direct `export declare ...` forms.
 */
function extractExportedNamesFromDts(dtsContent: string): Set<string> {
  const names = new Set<string>();

  for (const match of dtsContent.matchAll(/export\s+(?:type\s+)?\{([^}]+)\}(?!\s*from)/g)) {
    const body = match[1] ?? '';
    for (const rawEntry of body.split(',')) {
      const cleaned = rawEntry.replaceAll(/\btype\s+/g, '').trim();
      if (!cleaned) {
        continue;
      }
      const aliasParts = cleaned.split(/\s+as\s+/);
      const exportedName = (aliasParts[1] ?? aliasParts[0] ?? '').trim();
      if (exportedName) {
        names.add(exportedName);
      }
    }
  }

  for (const match of dtsContent.matchAll(
    /^export\s+(?:declare\s+)?(?:const|let|var|function|class|interface|type|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm,
  )) {
    const name = match[1];
    if (name) {
      names.add(name);
    }
  }

  return names;
}

function assertExactExportMatch(
  packageName: '@gradator/core' | '@gradator/css',
  dtsPath: string,
  manifest: ApiManifest,
): void {
  if (!existsSync(dtsPath)) {
    throw new Error(
      `[docs:api:verify] Missing packed declaration file at ${dtsPath}. Build packages first.`,
    );
  }

  const pkgEntry = manifest.packages.find((pkg) => pkg.packageName === packageName);
  if (!pkgEntry) {
    throw new Error(`[docs:api:verify] Missing manifest entry for ${packageName}.`);
  }

  const dtsExports = extractExportedNamesFromDts(readFileSync(dtsPath, 'utf8'));
  const documentedExports = new Set(pkgEntry.symbols.map((sym) => sym.name));

  const missing = [...dtsExports].filter((name) => !documentedExports.has(name)).sort();
  const extra = [...documentedExports].filter((name) => !dtsExports.has(name)).sort();

  if (missing.length > 0 || extra.length > 0) {
    throw new Error(
      `[docs:api:verify] Export mismatch for ${packageName}. Missing: [${missing.join(', ')}], Extra: [${extra.join(', ')}]`,
    );
  }

  for (const sym of pkgEntry.symbols) {
    for (const pattern of FORBIDDEN_INTERNAL_SOURCE_PATTERNS) {
      if (pattern.test(sym.sourceFile)) {
        throw new Error(
          `[docs:api:verify] Internal source file leaked into public API docs for ${packageName}: ${sym.name} (${sym.sourceFile})`,
        );
      }
    }
  }
}

const ANCHOR_FORMAT_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function extractHeadingAnchorsFromMarkdown(markdown: string): string[] {
  const anchors: string[] = [];
  for (const match of markdown.matchAll(/^#{1,6}\s+.*?\[#([^\]]+)\]\s*$/gm)) {
    const anchor = match[1]?.trim();
    if (anchor) {
      anchors.push(anchor);
    }
  }
  return anchors;
}

export function findDuplicateAnchors(anchors: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const anchor of anchors) {
    const key = anchor.toLowerCase();
    if (seen.has(key)) {
      duplicates.add(anchor);
    } else {
      seen.add(key);
    }
  }
  return [...duplicates].sort();
}

function assertUniqueAnchors(
  packageName: '@gradator/core' | '@gradator/css',
  markdown: string,
  manifest: ApiManifest,
): void {
  const pkgEntry = manifest.packages.find((pkg) => pkg.packageName === packageName);
  if (!pkgEntry) {
    throw new Error(`[docs:api:verify] Missing manifest entry for ${packageName}.`);
  }

  for (const sym of pkgEntry.symbols) {
    if (!ANCHOR_FORMAT_PATTERN.test(sym.anchor)) {
      throw new Error(
        `[docs:api:verify] Invalid anchor format "${sym.anchor}" for ${packageName}:${sym.name}.`,
      );
    }
  }

  const manifestAnchors = pkgEntry.symbols.map((sym) => sym.anchor);
  const manifestDuplicates = findDuplicateAnchors(manifestAnchors);
  if (manifestDuplicates.length > 0) {
    throw new Error(
      `[docs:api:verify] Duplicate manifest anchors in ${packageName}: [${manifestDuplicates.join(', ')}]`,
    );
  }

  const markdownAnchors = extractHeadingAnchorsFromMarkdown(markdown);
  const markdownDuplicates = findDuplicateAnchors(markdownAnchors);
  if (markdownDuplicates.length > 0) {
    throw new Error(
      `[docs:api:verify] Duplicate heading anchors in generated Markdown for ${packageName}: [${markdownDuplicates.join(', ')}]`,
    );
  }

  const markdownAnchorSet = new Set(markdownAnchors);
  const missingInMarkdown = manifestAnchors.filter((anchor) => !markdownAnchorSet.has(anchor));
  if (missingInMarkdown.length > 0) {
    throw new Error(
      `[docs:api:verify] Manifest anchors missing from Markdown in ${packageName}: [${missingInMarkdown.join(', ')}]`,
    );
  }
}

function assertFileUpToDate(filePath: string, expected: string, label: string): void {
  if (!existsSync(filePath)) {
    throw new Error(
      `[docs:api:verify] Missing generated ${label} at ${filePath}. Run "npm run docs:api:generate".`,
    );
  }
  const actual = readFileSync(filePath, 'utf8');
  if (actual !== expected) {
    throw new Error(
      `[docs:api:verify] Generated ${label} is out of date (${filePath}). Run "npm run docs:api:generate" and commit the updated output.`,
    );
  }
}

function main(): void {
  const { coreMarkdown, cssMarkdown, manifestJson, manifest } = generateApiArtifacts();

  assertExactExportMatch('@gradator/core', CORE_DTS_PATH, manifest);
  assertExactExportMatch('@gradator/css', CSS_DTS_PATH, manifest);

  assertUniqueAnchors('@gradator/core', coreMarkdown, manifest);
  assertUniqueAnchors('@gradator/css', cssMarkdown, manifest);

  assertFileUpToDate(CORE_MD_PATH, coreMarkdown, 'core API Markdown');
  assertFileUpToDate(CSS_MD_PATH, cssMarkdown, 'css API Markdown');
  assertFileUpToDate(MANIFEST_PATH, manifestJson, 'API manifest JSON');

  const summary = manifest.packages
    .map((pkg) => `${pkg.packageName}: ${String(pkg.exportCount)} exports`)
    .join(', ');
  console.log(
    `[docs:api:verify] OK (${summary}; 0 missing, 0 internal leaks, 0 duplicate anchors, 0 drift)`,
  );
}

const isDirectExecution =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main();
}
