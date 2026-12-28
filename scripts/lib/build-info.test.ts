import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatShortCommitTag, validateBuildInfo } from './build-info-types.ts';
import { inspectGitWorktree, resolveBuildInfo } from './build-info.ts';
import { resolveSiteConfig } from './site-config.ts';

function createTempGitRepo(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'gradator-build-info-'));
  execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir, stdio: 'ignore' });

  for (const [relPath, content] of [
    ['.gitignore', 'dist/\ndist-pages/\n.blume/\n'],
    ['packages/core/package.json', JSON.stringify({ name: '@gradator/core', version: '0.1.0' })],
    ['packages/css/package.json', JSON.stringify({ name: '@gradator/css', version: '0.1.0' })],
    ['apps/web/package.json', JSON.stringify({ name: '@gradator/web', version: '0.1.0' })],
    ['apps/docs/package.json', JSON.stringify({ name: '@gradator/docs', version: '0.1.0' })],
    ['src.txt', 'clean\n'],
  ] as const) {
    const full = path.join(dir, relPath);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }

  execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

describe('build-info', () => {
  it('distinguishes clean worktree with ignored build outputs from uncommitted source changes', () => {
    const repoDir = createTempGitRepo();
    try {
      const site = resolveSiteConfig({ mode: 'pages', env: {} });

      // Generated build artifacts under gitignored directories must NOT mark worktree dirty
      mkdirSync(path.join(repoDir, 'dist-pages'), { recursive: true });
      writeFileSync(path.join(repoDir, 'dist-pages', 'index.html'), '<html></html>', 'utf8');
      mkdirSync(path.join(repoDir, 'packages', 'core', 'dist'), { recursive: true });
      writeFileSync(path.join(repoDir, 'packages', 'core', 'dist', 'index.mjs'), '', 'utf8');

      const cleanInspection = inspectGitWorktree(repoDir);
      expect(cleanInspection.dirty).toBe(false);

      const cleanInfo = resolveBuildInfo({
        repoRoot: repoDir,
        site,
        env: { GRADATOR_PUBLISH_MODE: 'auto' },
        requireCleanWorktree: true,
      });
      expect(cleanInfo.dirty).toBe(false);
      expect(cleanInfo.commitSha).toBe(cleanInspection.headSha);
      expect(formatShortCommitTag(cleanInfo)).toBe(cleanInspection.headSha.slice(0, 7));

      // Uncommitted tracked source edit marks dirty=true and blocks publishable clean builds
      writeFileSync(path.join(repoDir, 'src.txt'), 'modified\n', 'utf8');
      const dirtyInspection = inspectGitWorktree(repoDir);
      expect(dirtyInspection.dirty).toBe(true);
      expect(dirtyInspection.dirtyPaths).toContain('src.txt');

      const localDirtyInfo = resolveBuildInfo({
        repoRoot: repoDir,
        site,
        env: {},
        requireCleanWorktree: false,
      });
      expect(localDirtyInfo.dirty).toBe(true);
      expect(formatShortCommitTag(localDirtyInfo)).toBe(
        `${cleanInspection.headSha.slice(0, 7)}-dirty`,
      );

      expect(() =>
        resolveBuildInfo({
          repoRoot: repoDir,
          site,
          env: { GRADATOR_PUBLISH_MODE: 'auto' },
          requireCleanWorktree: true,
        }),
      ).toThrow(/dirty worktree/i);
    } finally {
      rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('rejects GRADATOR_COMMIT_SHA mismatches against actual git HEAD', () => {
    const repoDir = createTempGitRepo();
    try {
      const site = resolveSiteConfig({ mode: 'pages', env: {} });
      expect(() =>
        resolveBuildInfo({
          repoRoot: repoDir,
          site,
          env: { GRADATOR_COMMIT_SHA: '0000000000000000000000000000000000000000' },
        }),
      ).toThrow(/does not match/i);
    } finally {
      rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('validates build-info JSON schema strictly', () => {
    const sha = '1111111111111111111111111111111111111111';
    const valid = validateBuildInfo({
      schemaVersion: 1,
      commitSha: sha,
      shortSha: sha.slice(0, 7),
      commitUrl: `https://github.com/mtsgi/gradator2/commit/${sha}`,
      dirty: false,
      builtAt: '2026-12-27T00:00:00.000Z',
      releaseStatus: 'development',
      npmPublished: false,
      publishMode: 'auto',
      targetRef: 'master',
      packages: { core: '0.1.0', css: '0.1.0', web: '0.1.0', docs: '0.1.0' },
      site: {
        origin: 'https://mtsgi.github.io',
        basePath: '/gradator2/',
        editorUrl: 'https://mtsgi.github.io/gradator2/',
        docsUrl: 'https://mtsgi.github.io/gradator2/docs/',
      },
    });
    expect(valid.shortSha).toBe('1111111');
    expect(() => validateBuildInfo({ ...valid, npmPublished: true })).toThrow(/npmPublished/i);
  });
});
