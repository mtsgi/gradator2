import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveDeployPlanFromRepo } from './resolve-deploy-plan.ts';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', [...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function writeFiles(repoDir: string, files: Readonly<Record<string, string>>): void {
  for (const [relPath, content] of Object.entries(files)) {
    const full = path.join(repoDir, relPath);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }
}

function setupRepoWithOriginMaster(): {
  readonly workDir: string;
  readonly pre20Sha: string;
  readonly post20Sha: string;
} {
  const root = mkdtempSync(path.join(os.tmpdir(), 'gradator-plan-git-'));
  tempDirs.push(root);

  const remoteDir = path.join(root, 'remote.git');
  const workDir = path.join(root, 'work');
  mkdirSync(remoteDir, { recursive: true });
  mkdirSync(workDir, { recursive: true });

  git(remoteDir, ['init', '--bare', '--initial-branch=master']);
  git(workDir, ['init', '--initial-branch=master']);
  git(workDir, ['config', 'user.email', 'test@example.com']);
  git(workDir, ['config', 'user.name', 'Test User']);
  git(workDir, ['remote', 'add', 'origin', remoteDir]);

  // Commit 1: pre-#20 commit (no pages-contract.json)
  writeFiles(workDir, {
    'package.json': JSON.stringify({ name: 'gradator2', scripts: { 'build:pages': 'node x' } }),
    'README.md': '# pre-20\n',
  });
  git(workDir, ['add', '.']);
  git(workDir, ['commit', '-m', 'pre-#20 commit']);
  const pre20Sha = git(workDir, ['rev-parse', 'HEAD']);

  // Commit 2: #20-compatible commit on master
  writeFiles(workDir, {
    'package.json': JSON.stringify({
      name: 'gradator2',
      scripts: {
        'build:pages': 'node scripts/build-pages.ts',
        'verify:pages': 'node scripts/verify-pages-artifact.ts',
        'test:pages': 'node x',
        'verify:docs': 'node x',
        'test:docs': 'node x',
      },
    }),
    'scripts/build-pages.ts': 'export {};\n',
    'scripts/verify-pages-artifact.ts': 'export {};\n',
    'scripts/lib/pages-contract.json': JSON.stringify({ integratedPagesVersion: 1 }),
    '.github/pages-publish.json': JSON.stringify({ version: 1, mode: 'auto', pinnedSha: null }),
  });
  git(workDir, ['add', '.']);
  git(workDir, ['commit', '-m', 'post-#20 commit']);
  const post20Sha = git(workDir, ['rev-parse', 'HEAD']);
  git(workDir, ['push', '-u', 'origin', 'master']);

  return { workDir, pre20Sha, post20Sha };
}

describe('resolveDeployPlanFromRepo (PR pinnedSha history anchored to trusted origin/master)', () => {
  it('rejects PR proposing an unmerged PR branch commit as pinnedSha', () => {
    const { workDir } = setupRepoWithOriginMaster();

    git(workDir, ['checkout', '-b', 'feat/unmerged-pin']);
    writeFiles(workDir, { 'feature.txt': 'unmerged commit\n' });
    git(workDir, ['add', '.']);
    git(workDir, ['commit', '-m', 'unmerged feature commit']);
    const unmergedPrCommitSha = git(workDir, ['rev-parse', 'HEAD']);

    // Propose pinning the unmerged PR commit itself
    writeFiles(workDir, {
      '.github/pages-publish.json': JSON.stringify({
        version: 1,
        mode: 'pinned',
        pinnedSha: unmergedPrCommitSha,
      }),
    });
    git(workDir, ['add', '.']);
    git(workDir, ['commit', '-m', 'propose pinning unmerged commit']);

    const result = resolveDeployPlanFromRepo({
      repoRoot: workDir,
      env: {
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_REF: 'refs/pull/99/merge',
      },
    });

    expect(result.decision.allowed).toBe(false);
    expect(result.decision.shouldPublish).toBe(false);
    expect(result.decision.reason).toMatch(/not reachable/i);
  });

  it('rejects PR proposing a pre-#20 commit on origin/master as pinnedSha', () => {
    const { workDir, pre20Sha } = setupRepoWithOriginMaster();

    git(workDir, ['checkout', '-b', 'feat/pin-pre20']);
    writeFiles(workDir, {
      '.github/pages-publish.json': JSON.stringify({
        version: 1,
        mode: 'pinned',
        pinnedSha: pre20Sha,
      }),
    });
    git(workDir, ['add', '.']);
    git(workDir, ['commit', '-m', 'propose pinning pre-#20 commit']);

    const result = resolveDeployPlanFromRepo({
      repoRoot: workDir,
      env: {
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_REF: 'refs/pull/100/merge',
      },
    });

    expect(result.decision.allowed).toBe(false);
    expect(result.decision.reason).toMatch(/#20/i);
  });

  it('allows PR pinning a trusted #20+ origin/master commit and behaves identically under Merge commit and Squash merge', () => {
    const { workDir, post20Sha } = setupRepoWithOriginMaster();

    // Advance master with one more commit so post20Sha is a historical master commit
    writeFiles(workDir, { 'CHANGELOG.md': 'v0.1.1\n' });
    git(workDir, ['add', '.']);
    git(workDir, ['commit', '-m', 'advance master']);
    git(workDir, ['push', 'origin', 'master']);

    // Create PR branch pinning post20Sha (already on origin/master)
    git(workDir, ['checkout', '-b', 'feat/pin-trusted']);
    writeFiles(workDir, {
      '.github/pages-publish.json': JSON.stringify({
        version: 1,
        mode: 'pinned',
        pinnedSha: post20Sha,
      }),
    });
    git(workDir, ['add', '.']);
    git(workDir, ['commit', '-m', 'pin to trusted post-#20 commit']);

    // 1. PR validation succeeds (anchored to origin/master) and never publishes
    const prResult = resolveDeployPlanFromRepo({
      repoRoot: workDir,
      env: {
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_REF: 'refs/pull/101/merge',
      },
    });
    expect(prResult.decision.allowed).toBe(true);
    expect(prResult.decision.shouldPublish).toBe(false);

    // 2. Simulate regular Merge commit onto master -> workflow_dispatch resolves post20Sha cleanly
    git(workDir, ['checkout', 'master']);
    const masterBeforeMerge = git(workDir, ['rev-parse', 'HEAD']);
    git(workDir, ['merge', '--no-ff', 'feat/pin-trusted', '-m', 'Merge PR #101']);

    const dispatchAfterMerge = resolveDeployPlanFromRepo({
      repoRoot: workDir,
      env: {
        GITHUB_EVENT_NAME: 'workflow_dispatch',
        GITHUB_REF: 'refs/heads/master',
        INPUT_TARGET_REF: '',
      },
    });
    expect(dispatchAfterMerge.decision.allowed).toBe(true);
    expect(dispatchAfterMerge.decision.shouldPublish).toBe(true);
    expect(dispatchAfterMerge.decision.publishMode).toBe('pinned');
    expect(dispatchAfterMerge.decision.targetSha).toBe(post20Sha);

    // 3. Reset master and simulate Squash merge onto master -> identical result!
    git(workDir, ['reset', '--hard', masterBeforeMerge]);
    git(workDir, ['merge', '--squash', 'feat/pin-trusted']);
    git(workDir, ['commit', '-m', 'Squash merge PR #101']);

    const dispatchAfterSquash = resolveDeployPlanFromRepo({
      repoRoot: workDir,
      env: {
        GITHUB_EVENT_NAME: 'workflow_dispatch',
        GITHUB_REF: 'refs/heads/master',
        INPUT_TARGET_REF: '',
      },
    });
    expect(dispatchAfterSquash.decision.allowed).toBe(true);
    expect(dispatchAfterSquash.decision.shouldPublish).toBe(true);
    expect(dispatchAfterSquash.decision.publishMode).toBe('pinned');
    expect(dispatchAfterSquash.decision.targetSha).toBe(post20Sha);
  });
});
