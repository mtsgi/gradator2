import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  classifyTargetRefInput,
  evaluateDeployPlan,
  type DeployEventName,
  type DeployPlanDecision,
} from '../lib/deploy-policy.ts';
import {
  isFullCommitSha,
  parsePagesPublishConfig,
  PUBLISH_CONFIG_RELATIVE_PATH,
  type PagesPublishConfig,
} from '../lib/publish-config.ts';
import { resolveSiteConfig, type GradatorSiteConfig } from '../lib/site-config.ts';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..');

const REQUIRED_PACKAGE_SCRIPTS: readonly string[] = [
  'build:pages',
  'verify:pages',
  'test:pages',
  'verify:docs',
  'test:docs',
];

export interface ResolveDeployPlanOptions {
  readonly repoRoot?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export interface ResolvedDeployPlanResult {
  readonly eventName: DeployEventName;
  readonly gitRef: string;
  readonly headSha: string;
  readonly trustedMasterSha: string;
  readonly masterConfig: PagesPublishConfig;
  readonly site: GradatorSiteConfig;
  readonly decision: DeployPlanDecision;
}

function git(repoRoot: string, args: readonly string[]): string {
  return execFileSync('git', [...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function tryGit(repoRoot: string, args: readonly string[]): string | null {
  try {
    return git(repoRoot, args);
  } catch {
    return null;
  }
}

function isCommitAncestor(repoRoot: string, ancestorSha: string, descendantRef: string): boolean {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', ancestorSha, descendantRef], {
      cwd: repoRoot,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

function checkIntegratedPagesContract(repoRoot: string, commitSha: string): boolean {
  const contractRaw = tryGit(repoRoot, ['show', `${commitSha}:scripts/lib/pages-contract.json`]);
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

  const pkgRaw = tryGit(repoRoot, ['show', `${commitSha}:package.json`]);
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

  const hasBuildScript =
    tryGit(repoRoot, ['cat-file', '-e', `${commitSha}:scripts/build-pages.ts`]) !== null;
  const hasVerifyScript =
    tryGit(repoRoot, ['cat-file', '-e', `${commitSha}:scripts/verify-pages-artifact.ts`]) !== null;

  return hasBuildScript && hasVerifyScript;
}

function resolveEventName(raw: string | undefined): DeployEventName {
  if (raw === 'pull_request' || raw === 'push' || raw === 'workflow_dispatch') {
    return raw;
  }
  return 'pull_request';
}

/**
 * 信頼済み `master` 履歴の基準 SHA を決定します。
 * - `refs/heads/master` 上の `push` / `workflow_dispatch`: チェックアウトされた `HEAD`（`master` 本体）
 * - `pull_request` および `master` 以外のブランチ: 必ず `refs/remotes/origin/master`（または明示指定の `TRUSTED_MASTER_REF`）を基準とし、
 *   未マージ PR のコミットを固定対象（`pinnedSha`）として許可しないようにします。
 */
function resolveTrustedMasterSha(
  repoRoot: string,
  eventName: DeployEventName,
  gitRef: string,
  headSha: string,
  env: Readonly<Record<string, string | undefined>>,
): string {
  const isTrustedMasterExecution =
    (eventName === 'push' || eventName === 'workflow_dispatch') && gitRef === 'refs/heads/master';

  if (isTrustedMasterExecution) {
    return headSha;
  }

  const trustedRef = env.TRUSTED_MASTER_REF?.trim() || 'refs/remotes/origin/master';
  const resolved = tryGit(repoRoot, ['rev-parse', '--verify', `${trustedRef}^{commit}`]);
  if (!resolved || !isFullCommitSha(resolved)) {
    throw new Error(
      `[resolve-deploy-plan] Could not resolve trusted master ref "${trustedRef}". Ensure origin/master is fetched before validating publish policy.`,
    );
  }
  return resolved;
}

export function resolveDeployPlanFromRepo(
  options: ResolveDeployPlanOptions = {},
): ResolvedDeployPlanResult {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const env = options.env ?? process.env;

  const eventName = resolveEventName(env.GITHUB_EVENT_NAME);
  const gitRef = env.GITHUB_REF ?? '';
  const headSha = git(repoRoot, ['rev-parse', 'HEAD']);
  const trustedMasterSha = resolveTrustedMasterSha(repoRoot, eventName, gitRef, headSha, env);
  const targetRefInput = (env.INPUT_TARGET_REF ?? '').trim();

  // Resolve site origin & base path from configure-pages outputs (or defaults on PRs)
  const site = resolveSiteConfig({
    mode: 'pages',
    env: {
      GRADATOR_SITE_ORIGIN: env.PAGES_ORIGIN || undefined,
      GRADATOR_BASE_PATH:
        env.PAGES_HAS_CONFIGURE === 'true' ? (env.PAGES_BASE_PATH ?? '') : undefined,
    },
  });

  const configPath = path.join(repoRoot, PUBLISH_CONFIG_RELATIVE_PATH);
  const masterConfig = parsePagesPublishConfig(
    readFileSync(configPath, 'utf8'),
    PUBLISH_CONFIG_RELATIVE_PATH,
  );

  // Validate pinnedSha strictly against trusted origin/master history (never against unmerged PR HEAD!)
  let isPinnedShaAncestorOfMaster: boolean | undefined;
  let pinnedShaHasIntegratedContract: boolean | undefined;
  if (masterConfig.mode === 'pinned' && masterConfig.pinnedSha !== null) {
    const pinnedExists = tryGit(repoRoot, ['cat-file', '-t', masterConfig.pinnedSha]) === 'commit';
    isPinnedShaAncestorOfMaster =
      pinnedExists && isCommitAncestor(repoRoot, masterConfig.pinnedSha, trustedMasterSha);
    pinnedShaHasIntegratedContract =
      pinnedExists && checkIntegratedPagesContract(repoRoot, masterConfig.pinnedSha);
  }

  let resolvedTargetSha = headSha;
  let isTargetAncestorOfMaster = isCommitAncestor(repoRoot, headSha, trustedMasterSha);
  let hasIntegratedContract = checkIntegratedPagesContract(repoRoot, headSha);

  if (eventName === 'workflow_dispatch') {
    const classified = classifyTargetRefInput(targetRefInput);
    if (classified.kind === 'invalid') {
      throw new Error(`[resolve-deploy-plan] ${classified.reason}`);
    }

    if (classified.kind === 'empty') {
      resolvedTargetSha =
        masterConfig.mode === 'pinned' && masterConfig.pinnedSha !== null
          ? masterConfig.pinnedSha
          : trustedMasterSha;
    } else if (classified.kind === 'sha') {
      const resolved = tryGit(repoRoot, ['rev-parse', '--verify', `${classified.value}^{commit}`]);
      if (!resolved || !isFullCommitSha(resolved)) {
        throw new Error(
          `[resolve-deploy-plan] Commit SHA "${classified.value}" was not found in this repository.`,
        );
      }
      resolvedTargetSha = resolved;
    } else {
      const resolved = tryGit(repoRoot, [
        'rev-parse',
        '--verify',
        `refs/tags/${classified.tagName}^{commit}`,
      ]);
      if (!resolved || !isFullCommitSha(resolved)) {
        throw new Error(
          `[resolve-deploy-plan] Tag "refs/tags/${classified.tagName}" was not found in this repository (branch names are not allowed).`,
        );
      }
      resolvedTargetSha = resolved;
    }

    isTargetAncestorOfMaster = isCommitAncestor(repoRoot, resolvedTargetSha, trustedMasterSha);
    hasIntegratedContract = checkIntegratedPagesContract(repoRoot, resolvedTargetSha);
  }

  const decision = evaluateDeployPlan({
    eventName,
    gitRef,
    headSha,
    masterHeadSha: trustedMasterSha,
    masterConfig,
    targetRefInput,
    resolvedTargetSha,
    isTargetAncestorOfMaster,
    hasIntegratedContract,
    isPinnedShaAncestorOfMaster,
    pinnedShaHasIntegratedContract,
  });

  return {
    eventName,
    gitRef,
    headSha,
    trustedMasterSha,
    masterConfig,
    site,
    decision,
  };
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

function main(): void {
  let result: ResolvedDeployPlanResult;
  try {
    result = resolveDeployPlanFromRepo();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeSummary(`### ❌ Deploy Plan Rejected\n\n- **Reason**: ${message}\n`);
    throw error;
  }

  const { eventName, gitRef, trustedMasterSha, masterConfig, site, decision } = result;

  writeSummary(
    [
      '### GitHub Pages Deploy Plan',
      '',
      `- **Event**: \`${eventName}\` (\`${gitRef || 'unknown'}\`)`,
      `- **Trusted \`master\` Base SHA**: \`${trustedMasterSha}\``,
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
    master_sha: trustedMasterSha,
  });

  console.log(`[resolve-deploy-plan] ${decision.reason}`);
}

const isDirectExecution =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main();
}
