import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  classifyTargetRefInput,
  evaluateDeployPlan,
  type DeployEventName,
} from '../lib/deploy-policy.ts';
import {
  isFullCommitSha,
  parsePagesPublishConfig,
  PUBLISH_CONFIG_RELATIVE_PATH,
} from '../lib/publish-config.ts';
import { resolveSiteConfig } from '../lib/site-config.ts';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..');

const REQUIRED_PACKAGE_SCRIPTS: readonly string[] = [
  'build:pages',
  'verify:pages',
  'test:pages',
  'verify:docs',
  'test:docs',
];

function git(args: readonly string[]): string {
  return execFileSync('git', [...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function tryGit(args: readonly string[]): string | null {
  try {
    return git(args);
  } catch {
    return null;
  }
}

function isCommitAncestor(ancestorSha: string, descendantRef: string): boolean {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', ancestorSha, descendantRef], {
      cwd: REPO_ROOT,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

function checkIntegratedPagesContract(commitSha: string): boolean {
  const contractRaw = tryGit(['show', `${commitSha}:scripts/lib/pages-contract.json`]);
  if (!contractRaw) {
    return false;
  }

  let contract: { readonly integratedPagesVersion?: unknown };
  try {
    contract = JSON.parse(contractRaw) as { readonly integratedPagesVersion?: unknown };
  } catch {
    return false;
  }
  if (contract.integratedPagesVersion !== 1) {
    return false;
  }

  const pkgRaw = tryGit(['show', `${commitSha}:package.json`]);
  if (!pkgRaw) {
    return false;
  }
  let pkg: { readonly scripts?: Record<string, unknown> };
  try {
    pkg = JSON.parse(pkgRaw) as { readonly scripts?: Record<string, unknown> };
  } catch {
    return false;
  }

  for (const scriptName of REQUIRED_PACKAGE_SCRIPTS) {
    if (typeof pkg.scripts?.[scriptName] !== 'string') {
      return false;
    }
  }

  const hasBuildScript = tryGit(['cat-file', '-e', `${commitSha}:scripts/build-pages.ts`]) !== null;
  const hasVerifyScript =
    tryGit(['cat-file', '-e', `${commitSha}:scripts/verify-pages-artifact.ts`]) !== null;

  return hasBuildScript && hasVerifyScript;
}

function writeGithubOutput(entries: Readonly<Record<string, string>>): void {
  const outputPath = process.env.GITHUB_OUTPUT;
  const lines = Object.entries(entries).map(([key, value]) => `${key}=${value}`);
  if (outputPath) {
    appendFileSync(outputPath, `${lines.join('\n')}\n`, 'utf8');
  } else {
    console.log(lines.join('\n'));
  }
}

function writeSummary(markdown: string): void {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    appendFileSync(summaryPath, `${markdown}\n`, 'utf8');
  }
}

function resolveEventName(raw: string | undefined): DeployEventName {
  if (raw === 'pull_request' || raw === 'push' || raw === 'workflow_dispatch') {
    return raw;
  }
  return 'pull_request';
}

function main(): void {
  const eventName = resolveEventName(process.env.GITHUB_EVENT_NAME);
  const gitRef = process.env.GITHUB_REF ?? '';
  const headSha = git(['rev-parse', 'HEAD']);
  const targetRefInput = (process.env.INPUT_TARGET_REF ?? '').trim();

  // Resolve site origin & base path from configure-pages outputs (or defaults on PRs)
  const site = resolveSiteConfig({
    mode: 'pages',
    env: {
      GRADATOR_SITE_ORIGIN: process.env.PAGES_ORIGIN || undefined,
      GRADATOR_BASE_PATH:
        process.env.PAGES_HAS_CONFIGURE === 'true'
          ? (process.env.PAGES_BASE_PATH ?? '')
          : undefined,
    },
  });

  const configPath = path.join(REPO_ROOT, PUBLISH_CONFIG_RELATIVE_PATH);
  const masterConfig = parsePagesPublishConfig(
    readFileSync(configPath, 'utf8'),
    PUBLISH_CONFIG_RELATIVE_PATH,
  );

  // Determine pinnedSha validity whenever mode is pinned (catches broken configs in PR CI too)
  let isPinnedShaAncestorOfMaster: boolean | undefined;
  let pinnedShaHasIntegratedContract: boolean | undefined;
  if (masterConfig.mode === 'pinned' && masterConfig.pinnedSha !== null) {
    const pinnedExists = tryGit(['cat-file', '-t', masterConfig.pinnedSha]) === 'commit';
    isPinnedShaAncestorOfMaster = pinnedExists && isCommitAncestor(masterConfig.pinnedSha, headSha);
    pinnedShaHasIntegratedContract =
      pinnedExists && checkIntegratedPagesContract(masterConfig.pinnedSha);
  }

  let resolvedTargetSha = headSha;
  let isTargetAncestorOfMaster = true;
  let hasIntegratedContract = checkIntegratedPagesContract(headSha);

  if (eventName === 'workflow_dispatch') {
    const classified = classifyTargetRefInput(targetRefInput);
    if (classified.kind === 'invalid') {
      writeSummary(`### ❌ Deploy Plan Rejected\n\n- **Reason**: ${classified.reason}\n`);
      throw new Error(`[resolve-deploy-plan] ${classified.reason}`);
    }

    if (classified.kind === 'empty') {
      resolvedTargetSha =
        masterConfig.mode === 'pinned' && masterConfig.pinnedSha !== null
          ? masterConfig.pinnedSha
          : headSha;
    } else if (classified.kind === 'sha') {
      const resolved = tryGit(['rev-parse', '--verify', `${classified.value}^{commit}`]);
      if (!resolved || !isFullCommitSha(resolved)) {
        const msg = `Commit SHA "${classified.value}" was not found in this repository.`;
        writeSummary(`### ❌ Deploy Plan Rejected\n\n- **Reason**: ${msg}\n`);
        throw new Error(`[resolve-deploy-plan] ${msg}`);
      }
      resolvedTargetSha = resolved;
    } else {
      const resolved = tryGit([
        'rev-parse',
        '--verify',
        `refs/tags/${classified.tagName}^{commit}`,
      ]);
      if (!resolved || !isFullCommitSha(resolved)) {
        const msg = `Tag "refs/tags/${classified.tagName}" was not found in this repository (branch names are not allowed).`;
        writeSummary(`### ❌ Deploy Plan Rejected\n\n- **Reason**: ${msg}\n`);
        throw new Error(`[resolve-deploy-plan] ${msg}`);
      }
      resolvedTargetSha = resolved;
    }

    isTargetAncestorOfMaster = isCommitAncestor(resolvedTargetSha, headSha);
    hasIntegratedContract = checkIntegratedPagesContract(resolvedTargetSha);
  }

  const decision = evaluateDeployPlan({
    eventName,
    gitRef,
    headSha,
    masterHeadSha: headSha,
    masterConfig,
    targetRefInput,
    resolvedTargetSha,
    isTargetAncestorOfMaster,
    hasIntegratedContract,
    isPinnedShaAncestorOfMaster,
    pinnedShaHasIntegratedContract,
  });

  writeSummary(
    [
      '### GitHub Pages Deploy Plan',
      '',
      `- **Event**: \`${eventName}\` (\`${gitRef || 'unknown'}\`)`,
      `- **Policy (\`.github/pages-publish.json\`)**: mode=\`${masterConfig.mode}\`, pinnedSha=\`${masterConfig.pinnedSha ?? 'null'}\``,
      `- **Target SHA**: \`${decision.targetSha}\` (ref: \`${decision.targetRef}\`)`,
      `- **Should Publish**: \`${String(decision.shouldPublish)}\` (mode: \`${decision.publishMode}\`)`,
      `- **Target Site**: Editor \`${site.editorUrl}\` / Docs \`${site.docsUrl}\``,
      `- **Decision**: ${decision.allowed ? '✅ Allowed' : '❌ Rejected'} — ${decision.reason}`,
      '',
    ].join('\n'),
  );

  if (!decision.allowed) {
    throw new Error(`[resolve-deploy-plan] ${decision.reason}`);
  }

  writeGithubOutput({
    target_sha: decision.targetSha,
    should_publish: String(decision.shouldPublish),
    publish_mode: decision.publishMode,
    target_ref: decision.targetRef,
    require_clean_worktree: decision.requireCleanWorktree ? '1' : '0',
    site_origin: site.siteOrigin,
    base_path: site.basePath,
    editor_url: site.editorUrl,
    docs_url: site.docsUrl,
    master_sha: headSha,
  });

  console.log(`[resolve-deploy-plan] ${decision.reason}`);
}

main();
