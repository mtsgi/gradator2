import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type BuildPublishMode,
  type GradatorBuildInfo,
  validateBuildInfo,
} from './build-info-types.ts';
import { isFullCommitSha } from './publish-config.ts';
import { GITHUB_REPO_URL, type GradatorSiteConfig } from './site-config.ts';

function findRepoRootFrom(startDir: string): string | null {
  let current = path.resolve(startDir);
  for (;;) {
    if (
      existsSync(path.join(current, 'package.json')) &&
      existsSync(path.join(current, 'packages', 'core', 'package.json'))
    ) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REPO_ROOT =
  findRepoRootFrom(LIB_DIR) ?? findRepoRootFrom(process.cwd()) ?? path.resolve(LIB_DIR, '..', '..');

const IGNORED_GENERATED_STATUS_PREFIXES: readonly string[] = [
  '.dist-pages-staging/',
  'dist-pages/',
];

export interface GitWorktreeInspection {
  readonly headSha: string;
  readonly dirty: boolean;
  readonly dirtyPaths: readonly string[];
}

export interface ResolveBuildInfoOptions {
  readonly repoRoot?: string;
  readonly site: GradatorSiteConfig;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly requireCleanWorktree?: boolean;
}

function readPackageVersion(repoRoot: string, relativePkgPath: string): string {
  const fullPath = path.join(repoRoot, relativePkgPath);
  const parsed = JSON.parse(readFileSync(fullPath, 'utf8')) as { readonly version?: unknown };
  if (typeof parsed.version !== 'string' || parsed.version.trim() === '') {
    throw new Error(`[build-info] Missing valid version in ${relativePkgPath}.`);
  }
  return parsed.version.trim();
}

export function readWorkspacePackageVersions(
  repoRoot: string = DEFAULT_REPO_ROOT,
): GradatorBuildInfo['packages'] {
  return {
    core: readPackageVersion(repoRoot, 'packages/core/package.json'),
    css: readPackageVersion(repoRoot, 'packages/css/package.json'),
    web: readPackageVersion(repoRoot, 'apps/web/package.json'),
    docs: readPackageVersion(repoRoot, 'apps/docs/package.json'),
  };
}

/**
 * Git チェックアウトの HEAD SHA と未コミット変更（ソース変更・ステージ済み・未追跡非無視ファイル）を検査します。
 * `.gitignore` 対象の生成成果物（`dist/`, `dist-pages/`, `.blume/` 等）は `git status --porcelain` で除外されるため、
 * ビルド成果物の存在とソース変更を明確に区別できます。
 */
export function inspectGitWorktree(repoRoot: string = DEFAULT_REPO_ROOT): GitWorktreeInspection {
  const headSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

  if (!isFullCommitSha(headSha)) {
    throw new Error(`[build-info] Unexpected git HEAD SHA: "${headSha}"`);
  }

  const rawStatus = execFileSync('git', ['status', '--porcelain=v1'], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const dirtyPaths = rawStatus
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0)
    .map((line) => line.slice(3).trim())
    .filter(
      (filePath) =>
        !IGNORED_GENERATED_STATUS_PREFIXES.some(
          (prefix) => filePath === prefix.slice(0, -1) || filePath.startsWith(prefix),
        ),
    );

  return {
    headSha,
    dirty: dirtyPaths.length > 0,
    dirtyPaths,
  };
}

function resolvePublishMode(raw: string | undefined): BuildPublishMode {
  if (!raw || raw.trim() === '') {
    return 'local';
  }
  const normalized = raw.trim();
  if (
    normalized === 'auto' ||
    normalized === 'pinned' ||
    normalized === 'pr' ||
    normalized === 'branch' ||
    normalized === 'local'
  ) {
    return normalized;
  }
  throw new Error(`[build-info] Invalid GRADATOR_PUBLISH_MODE: "${raw}"`);
}

export function resolveBuildInfo(options: ResolveBuildInfoOptions): GradatorBuildInfo {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const env = options.env ?? process.env;

  if (env.GRADATOR_BUILD_INFO_JSON && env.GRADATOR_BUILD_INFO_JSON.trim() !== '') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(env.GRADATOR_BUILD_INFO_JSON);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`[build-info] Invalid GRADATOR_BUILD_INFO_JSON: ${message}`);
    }
    return validateBuildInfo(parsed, 'GRADATOR_BUILD_INFO_JSON');
  }

  const requireClean = options.requireCleanWorktree ?? env.GRADATOR_REQUIRE_CLEAN_WORKTREE === '1';
  const worktree = inspectGitWorktree(repoRoot);

  const explicitSha = env.GRADATOR_COMMIT_SHA?.trim();
  if (explicitSha !== undefined && explicitSha !== '') {
    if (!isFullCommitSha(explicitSha)) {
      throw new Error(
        `[build-info] GRADATOR_COMMIT_SHA must be a 40-char lowercase hex SHA, got "${explicitSha}".`,
      );
    }
    if (explicitSha !== worktree.headSha) {
      throw new Error(
        `[build-info] Checked-out HEAD (${worktree.headSha}) does not match expected GRADATOR_COMMIT_SHA (${explicitSha}).`,
      );
    }
  }

  if (requireClean && worktree.dirty) {
    throw new Error(
      `[build-info] Refusing to produce a publishable artifact from a dirty worktree. Uncommitted changes: ${worktree.dirtyPaths.join(', ')}`,
    );
  }

  const commitSha = worktree.headSha;
  const builtAtRaw = env.GRADATOR_BUILT_AT?.trim();
  const builtAt = builtAtRaw && builtAtRaw.length > 0 ? builtAtRaw : new Date().toISOString();
  const publishMode = resolvePublishMode(env.GRADATOR_PUBLISH_MODE);
  const targetRef =
    env.GRADATOR_TARGET_REF?.trim() && env.GRADATOR_TARGET_REF.trim().length > 0
      ? env.GRADATOR_TARGET_REF.trim()
      : publishMode === 'local'
        ? 'local'
        : commitSha;

  const packages = readWorkspacePackageVersions(repoRoot);

  return validateBuildInfo(
    {
      schemaVersion: 1,
      commitSha,
      shortSha: commitSha.slice(0, 7),
      commitUrl: `${GITHUB_REPO_URL}/commit/${commitSha}`,
      dirty: worktree.dirty,
      builtAt,
      releaseStatus: 'development',
      npmPublished: false,
      publishMode,
      targetRef,
      packages,
      site: {
        origin: options.site.siteOrigin,
        basePath: options.site.basePath,
        editorUrl: options.site.editorUrl,
        docsUrl: options.site.docsUrl,
      },
    },
    'resolved build info',
  );
}
