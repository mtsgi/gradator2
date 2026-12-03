import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PAGES_BASE_PATH, resolveBasePath } from '../apps/web/src/lib/base-path.ts';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const VP_BIN = path.join(
  REPO_ROOT,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'vp.cmd' : 'vp',
);

const WEB_DIST_DIR = path.join(REPO_ROOT, 'apps', 'web', 'dist');
const PAGES_DIST_DIR = path.join(REPO_ROOT, 'dist-pages');

function runVp(args: readonly string[], env: NodeJS.ProcessEnv = process.env): void {
  if (!existsSync(VP_BIN)) {
    throw new Error(`Vite+ binary not found at ${VP_BIN}. Run "npm ci" first.`);
  }

  execFileSync(VP_BIN, [...args], {
    cwd: REPO_ROOT,
    env,
    stdio: 'inherit',
  });
}

function main(): void {
  const basePath = resolveBasePath(process.env.GRADATOR_BASE_PATH, DEFAULT_PAGES_BASE_PATH);
  console.log(`[build:pages] Building workspace packages and apps/web with base "${basePath}"...`);

  // 1. Build workspace libraries first to ensure workspace packages remain publishable and clean.
  runVp(['-C', 'packages/core', 'pack']);
  runVp(['-C', 'packages/css', 'pack']);

  // 2. Build apps/web directly with GRADATOR_BASE_PATH so Vite Task cache cannot return a stale base.
  runVp(['-C', 'apps/web', 'build'], {
    ...process.env,
    GRADATOR_BASE_PATH: basePath,
  });

  const webIndexHtml = path.join(WEB_DIST_DIR, 'index.html');
  if (!existsSync(webIndexHtml)) {
    throw new Error(`[build:pages] Expected apps/web build output at ${webIndexHtml}`);
  }

  // 3. Stage into a single clean Pages artifact directory (dist-pages/).
  rmSync(PAGES_DIST_DIR, { recursive: true, force: true });
  mkdirSync(PAGES_DIST_DIR, { recursive: true });
  cpSync(WEB_DIST_DIR, PAGES_DIST_DIR, { recursive: true });

  // Issue #20 extension point:
  // When apps/docs is introduced (#19 / #20), build apps/docs with base `${basePath}docs/`
  // and copy its static output into `path.join(PAGES_DIST_DIR, 'docs')` so both the editor
  // (`${basePath}`) and docs (`${basePath}docs/`) ship in a single GitHub Pages artifact.

  console.log(
    `[build:pages] Staged GitHub Pages artifact in ${PAGES_DIST_DIR} (base: ${basePath})`,
  );
}

main();
