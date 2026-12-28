import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectGitWorktree, resolveBuildInfo } from './lib/build-info.ts';
import {
  formatBuildInfoJson,
  renderCustom404Html,
  renderRootLlmsTxt,
} from './lib/pages-artifacts.ts';
import { resolveSiteConfig } from './lib/site-config.ts';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const BIN_EXT = process.platform === 'win32' ? '.cmd' : '';
const VP_BIN = path.join(REPO_ROOT, 'node_modules', '.bin', `vp${BIN_EXT}`);
const BLUME_BIN = path.join(REPO_ROOT, 'node_modules', '.bin', `blume${BIN_EXT}`);

const CORE_DIST_DIR = path.join(REPO_ROOT, 'packages', 'core', 'dist');
const CSS_DIST_DIR = path.join(REPO_ROOT, 'packages', 'css', 'dist');
const WEB_DIR = path.join(REPO_ROOT, 'apps', 'web');
const WEB_DIST_DIR = path.join(WEB_DIR, 'dist');
const DOCS_DIR = path.join(REPO_ROOT, 'apps', 'docs');
const DOCS_DIST_DIR = path.join(DOCS_DIR, 'dist');
const DOCS_BLUME_CACHE_DIR = path.join(DOCS_DIR, '.blume');
const PAGES_STAGING_DIR = path.join(REPO_ROOT, '.dist-pages-staging');
const PAGES_DIST_DIR = path.join(REPO_ROOT, 'dist-pages');

function runBinary(
  binPath: string,
  args: readonly string[],
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (!existsSync(binPath)) {
    throw new Error(`[build:pages] Required binary not found at ${binPath}. Run "npm ci" first.`);
  }

  execFileSync(binPath, [...args], {
    cwd,
    env,
    stdio: 'inherit',
  });
}

function cleanOutputs(): void {
  for (const dir of [
    CORE_DIST_DIR,
    CSS_DIST_DIR,
    WEB_DIST_DIR,
    DOCS_DIST_DIR,
    DOCS_BLUME_CACHE_DIR,
    PAGES_STAGING_DIR,
    PAGES_DIST_DIR,
  ]) {
    rmSync(dir, { recursive: true, force: true });
  }
}

function main(): void {
  const site = resolveSiteConfig({ mode: 'pages', env: process.env });
  const requireCleanWorktree = process.env.GRADATOR_REQUIRE_CLEAN_WORKTREE === '1';
  const buildInfo = resolveBuildInfo({
    repoRoot: REPO_ROOT,
    site,
    env: process.env,
    requireCleanWorktree,
  });

  const serializedBuildInfo = JSON.stringify(buildInfo);

  console.log(
    `[build:pages] Building integrated GitHub Pages artifact (origin: "${site.siteOrigin}", base: "${site.basePath}", docsBase: "${site.docsBasePath}", commit: ${buildInfo.shortSha}${buildInfo.dirty ? '-dirty' : ''}, mode: ${buildInfo.publishMode})...`,
  );

  // Clean previous outputs & Blume cache before building so stale bases/files can never leak
  // and a failed build never leaves an older dist-pages/ behind.
  cleanOutputs();

  const sharedBuildEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GRADATOR_SITE_ORIGIN: site.siteOrigin,
    GRADATOR_BASE_PATH: site.basePath,
    GRADATOR_DOCS_SITE: site.siteOrigin,
    GRADATOR_DOCS_BASE: site.docsBaseNoTrailing,
    GRADATOR_BUILD_INFO_JSON: serializedBuildInfo,
  };

  try {
    // 1. Build @gradator/core and @gradator/css strictly ONCE for this integrated Pages build unit.
    console.log('[build:pages] Step 1/4: Building @gradator/core and @gradator/css once...');
    runBinary(VP_BIN, ['-C', 'packages/core', 'pack'], REPO_ROOT, sharedBuildEnv);
    runBinary(VP_BIN, ['-C', 'packages/css', 'pack'], REPO_ROOT, sharedBuildEnv);

    for (const requiredLibArtifact of [
      path.join(CORE_DIST_DIR, 'index.mjs'),
      path.join(CORE_DIST_DIR, 'index.d.mts'),
      path.join(CSS_DIST_DIR, 'index.mjs'),
      path.join(CSS_DIST_DIR, 'index.d.mts'),
    ]) {
      if (!existsSync(requiredLibArtifact)) {
        throw new Error(`[build:pages] Missing workspace library artifact: ${requiredLibArtifact}`);
      }
    }

    // 2. Build apps/web (Editor) directly so Vite Task cache cannot serve a stale base/build-info.
    console.log('[build:pages] Step 2/4: Building apps/web (Editor)...');
    runBinary(VP_BIN, ['-C', 'apps/web', 'build'], REPO_ROOT, sharedBuildEnv);

    const webIndexHtml = path.join(WEB_DIST_DIR, 'index.html');
    if (!existsSync(webIndexHtml)) {
      throw new Error(`[build:pages] Expected apps/web build output at ${webIndexHtml}`);
    }
    if (existsSync(path.join(WEB_DIST_DIR, 'docs'))) {
      throw new Error(
        '[build:pages] Collision detected: apps/web/dist already contains a "docs" entry.',
      );
    }

    // 3. Build apps/docs (Blume) directly (without vp run -r dependsOn) to reuse the single Core/CSS build above.
    console.log('[build:pages] Step 3/4: Building apps/docs (Blume)...');
    runBinary(BLUME_BIN, ['build'], DOCS_DIR, sharedBuildEnv);

    const docsIndexHtml = path.join(DOCS_DIST_DIR, 'index.html');
    if (!existsSync(docsIndexHtml)) {
      throw new Error(`[build:pages] Expected apps/docs build output at ${docsIndexHtml}`);
    }

    // 4. Stage Editor + Docs + shared 404.html + build-info.json + root guide llms.txt atomically.
    console.log('[build:pages] Step 4/4: Staging integrated artifact...');
    mkdirSync(PAGES_STAGING_DIR, { recursive: true });
    cpSync(WEB_DIST_DIR, PAGES_STAGING_DIR, { recursive: true });

    const stagedDocsDir = path.join(PAGES_STAGING_DIR, 'docs');
    mkdirSync(stagedDocsDir, { recursive: true });
    cpSync(DOCS_DIST_DIR, stagedDocsDir, { recursive: true });

    // Generate shared bilingual custom 404.html (preserving HTTP 404 without unconditional redirects).
    const custom404Html = renderCustom404Html(site);
    writeFileSync(path.join(PAGES_STAGING_DIR, '404.html'), custom404Html, 'utf8');

    // Keep docs/404.html aligned if Blume emitted one so direct requests under docs/ are also consistent.
    const docs404Path = path.join(stagedDocsDir, '404.html');
    if (existsSync(docs404Path)) {
      writeFileSync(docs404Path, custom404Html, 'utf8');
    }

    // Generate root build-info.json and root guide llms.txt (authoritative AI corpus stays under docs/).
    writeFileSync(
      path.join(PAGES_STAGING_DIR, 'build-info.json'),
      formatBuildInfoJson(buildInfo),
      'utf8',
    );
    writeFileSync(
      path.join(PAGES_STAGING_DIR, 'llms.txt'),
      renderRootLlmsTxt(site, buildInfo),
      'utf8',
    );

    if (requireCleanWorktree) {
      const afterWorktree = inspectGitWorktree(REPO_ROOT);
      if (afterWorktree.dirty) {
        throw new Error(
          `[build:pages] Build mutated tracked/unignored files during a clean publishable build: ${afterWorktree.dirtyPaths.join(', ')}`,
        );
      }
      if (afterWorktree.headSha !== buildInfo.commitSha) {
        throw new Error(
          `[build:pages] Git HEAD changed during build (${buildInfo.commitSha} -> ${afterWorktree.headSha}).`,
        );
      }
    }

    renameSync(PAGES_STAGING_DIR, PAGES_DIST_DIR);
  } catch (error) {
    rmSync(PAGES_STAGING_DIR, { recursive: true, force: true });
    rmSync(PAGES_DIST_DIR, { recursive: true, force: true });
    throw error;
  }

  console.log(
    `[build:pages] Staged integrated GitHub Pages artifact in ${PAGES_DIST_DIR} (editor: ${site.editorUrl}, docs: ${site.docsUrl})`,
  );
}

main();
