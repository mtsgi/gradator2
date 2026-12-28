import {
  ARTIFACT_ID_PATTERN,
  parseStrictVerifiedDirty,
  SHA256_HEX_PATTERN,
} from './artifact-provenance.ts';
import type { BuildPublishMode, GradatorBuildInfo } from './build-info-types.ts';
import { isFullCommitSha, type PagesPublishConfig } from './publish-config.ts';

export type DeployEventName = 'pull_request' | 'push' | 'workflow_dispatch';

export interface DeployPlanInput {
  readonly eventName: DeployEventName;
  readonly gitRef: string;
  readonly headSha: string;
  readonly masterHeadSha: string;
  readonly masterConfig: PagesPublishConfig;
  readonly targetRefInput: string;
  readonly resolvedTargetSha: string;
  readonly isTargetAncestorOfMaster: boolean;
  readonly hasIntegratedContract: boolean;
  readonly isPinnedShaAncestorOfMaster?: boolean;
  readonly pinnedShaHasIntegratedContract?: boolean;
}

export interface DeployPlanDecision {
  readonly allowed: boolean;
  readonly shouldPublish: boolean;
  readonly targetSha: string;
  readonly publishMode: BuildPublishMode;
  readonly targetRef: string;
  readonly requireCleanWorktree: boolean;
  readonly reason: string;
}

export interface PreDeployGateInput {
  readonly eventName: DeployEventName;
  readonly plannedPublishMode: 'auto' | 'pinned';
  readonly plannedTargetSha: string;
  readonly verifiedSha: string;
  readonly verifiedDirtyRaw: string | undefined;
  readonly verifiedPublishMode: string | undefined;
  readonly expectedArtifactId: string;
  readonly actualArtifactId: string;
  readonly expectedBuildInfoSha256: string;
  readonly actualBuildInfoSha256: string;
  readonly actualArtifactBuildInfo: Pick<
    GradatorBuildInfo,
    'commitSha' | 'dirty' | 'publishMode' | 'npmPublished'
  >;
  readonly liveMasterConfig: PagesPublishConfig;
  readonly liveMasterHeadSha: string;
}

export interface PreDeployGateDecision {
  readonly action: 'deploy' | 'skip' | 'fail';
  readonly reason: string;
}

const SAFE_TAG_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/;
const SHORT_OR_FULL_SHA_PATTERN = /^[0-9a-f]{7,40}$/i;

/**
 * `workflow_dispatch` の `target_ref` 入力を構文検証し、許可される種別（空 / コミットSHA / タグ名）へ分類します。
 * ブランチ指定（`refs/heads/...`, `origin/...`）、相対参照（`HEAD~1`, `master^`）、制御文字等は明示拒否します。
 */
export function classifyTargetRefInput(
  rawInput: string,
):
  | { readonly kind: 'empty' }
  | { readonly kind: 'sha'; readonly value: string }
  | { readonly kind: 'tag'; readonly tagName: string }
  | { readonly kind: 'invalid'; readonly reason: string } {
  const trimmed = rawInput.trim();
  if (trimmed === '') {
    return { kind: 'empty' };
  }

  if (
    trimmed.includes('..') ||
    trimmed.includes('~') ||
    trimmed.includes('^') ||
    trimmed.includes(':') ||
    trimmed.includes(' ') ||
    trimmed.includes('\\') ||
    trimmed.startsWith('-')
  ) {
    return {
      kind: 'invalid',
      reason: `Unsupported ref syntax "${trimmed}". Specify a commit SHA or tag name only.`,
    };
  }

  if (
    trimmed.startsWith('refs/heads/') ||
    trimmed.startsWith('refs/remotes/') ||
    trimmed.startsWith('refs/pull/') ||
    trimmed.startsWith('origin/') ||
    trimmed === 'HEAD' ||
    trimmed === 'master' ||
    trimmed === 'main'
  ) {
    return {
      kind: 'invalid',
      reason: `Branch or symbolic refs ("${trimmed}") are not allowed in target_ref. Leave empty for master HEAD or specify an immutable commit SHA or tag.`,
    };
  }

  if (trimmed.startsWith('refs/tags/')) {
    const tagName = trimmed.slice('refs/tags/'.length);
    if (!SAFE_TAG_NAME_PATTERN.test(tagName) || tagName.endsWith('/')) {
      return { kind: 'invalid', reason: `Invalid tag reference "${trimmed}".` };
    }
    return { kind: 'tag', tagName };
  }

  if (SHORT_OR_FULL_SHA_PATTERN.test(trimmed)) {
    return { kind: 'sha', value: trimmed.toLowerCase() };
  }

  if (SAFE_TAG_NAME_PATTERN.test(trimmed) && !trimmed.endsWith('/')) {
    return { kind: 'tag', tagName: trimmed };
  }

  return {
    kind: 'invalid',
    reason: `Unrecognized target_ref "${trimmed}". Specify a commit SHA (7-40 hex chars) or tag name.`,
  };
}

/**
 * `plan` ジョブでの公開計画を純粋関数として評価します。
 */
export function evaluateDeployPlan(input: DeployPlanInput): DeployPlanDecision {
  if (!isFullCommitSha(input.headSha)) {
    return {
      allowed: false,
      shouldPublish: false,
      targetSha: input.headSha,
      publishMode: 'branch',
      targetRef: input.gitRef,
      requireCleanWorktree: false,
      reason: `Invalid headSha "${input.headSha}".`,
    };
  }

  // Pull requests: always validate PR head, never publish to GitHub Pages.
  if (input.eventName === 'pull_request') {
    if (input.masterConfig.mode === 'pinned') {
      if (input.isPinnedShaAncestorOfMaster === false) {
        return {
          allowed: false,
          shouldPublish: false,
          targetSha: input.headSha,
          publishMode: 'pr',
          targetRef: input.gitRef,
          requireCleanWorktree: false,
          reason: `Configured pinnedSha (${input.masterConfig.pinnedSha}) is not reachable from repository history.`,
        };
      }
      if (input.pinnedShaHasIntegratedContract === false) {
        return {
          allowed: false,
          shouldPublish: false,
          targetSha: input.headSha,
          publishMode: 'pr',
          targetRef: input.gitRef,
          requireCleanWorktree: false,
          reason: `Configured pinnedSha (${input.masterConfig.pinnedSha}) does not support Issue #20 integrated GitHub Pages deployment.`,
        };
      }
    }

    return {
      allowed: true,
      shouldPublish: false,
      targetSha: input.headSha,
      publishMode: 'pr',
      targetRef: input.gitRef,
      requireCleanWorktree: false,
      reason: 'Pull request validation only; GitHub Pages deployment is disabled for PRs.',
    };
  }

  // Non-master push: run normal CI only, never publish.
  if (input.eventName === 'push' && input.gitRef !== 'refs/heads/master') {
    return {
      allowed: true,
      shouldPublish: false,
      targetSha: input.headSha,
      publishMode: 'branch',
      targetRef: input.gitRef,
      requireCleanWorktree: false,
      reason: `Branch "${input.gitRef}" is not refs/heads/master; running CI only without publishing.`,
    };
  }

  // workflow_dispatch must ONLY execute from trusted master workflow.
  if (input.eventName === 'workflow_dispatch' && input.gitRef !== 'refs/heads/master') {
    return {
      allowed: false,
      shouldPublish: false,
      targetSha: input.headSha,
      publishMode: 'branch',
      targetRef: input.gitRef,
      requireCleanWorktree: false,
      reason: `Refusing workflow_dispatch from non-master ref "${input.gitRef}". Run workflow_dispatch from master only.`,
    };
  }

  // Push to master
  if (input.eventName === 'push') {
    if (input.masterConfig.mode === 'pinned') {
      if (input.isPinnedShaAncestorOfMaster === false) {
        return {
          allowed: false,
          shouldPublish: false,
          targetSha: input.headSha,
          publishMode: 'branch',
          targetRef: 'master',
          requireCleanWorktree: false,
          reason: `Pinned commit ${input.masterConfig.pinnedSha} in .github/pages-publish.json is not an ancestor of master.`,
        };
      }
      if (input.pinnedShaHasIntegratedContract === false) {
        return {
          allowed: false,
          shouldPublish: false,
          targetSha: input.headSha,
          publishMode: 'branch',
          targetRef: 'master',
          requireCleanWorktree: false,
          reason: `Pinned commit ${input.masterConfig.pinnedSha} in .github/pages-publish.json is pre-#20 and does not support integrated Pages deployment.`,
        };
      }

      return {
        allowed: true,
        shouldPublish: false,
        targetSha: input.headSha,
        publishMode: 'branch',
        targetRef: 'master',
        requireCleanWorktree: false,
        reason: `Site is pinned to ${input.masterConfig.pinnedSha}; running continuous CI on master (${input.headSha}) without overwriting the live site.`,
      };
    }

    // master push in auto mode
    if (!input.hasIntegratedContract) {
      return {
        allowed: false,
        shouldPublish: false,
        targetSha: input.headSha,
        publishMode: 'auto',
        targetRef: 'master',
        requireCleanWorktree: true,
        reason: `Commit ${input.headSha} does not declare Issue #20 integrated Pages contract; refusing to publish.`,
      };
    }

    return {
      allowed: true,
      shouldPublish: true,
      targetSha: input.headSha,
      publishMode: 'auto',
      targetRef: 'master',
      requireCleanWorktree: true,
      reason: `Auto mode enabled on master; validating and publishing ${input.headSha}.`,
    };
  }

  // workflow_dispatch on trusted refs/heads/master
  if (!isFullCommitSha(input.resolvedTargetSha)) {
    return {
      allowed: false,
      shouldPublish: false,
      targetSha: input.resolvedTargetSha,
      publishMode: input.masterConfig.mode,
      targetRef: input.targetRefInput || 'master',
      requireCleanWorktree: true,
      reason: `Target ref "${input.targetRefInput}" did not resolve to a valid 40-char commit SHA.`,
    };
  }

  if (!input.isTargetAncestorOfMaster) {
    return {
      allowed: false,
      shouldPublish: false,
      targetSha: input.resolvedTargetSha,
      publishMode: input.masterConfig.mode,
      targetRef: input.targetRefInput || input.resolvedTargetSha,
      requireCleanWorktree: true,
      reason: `Refusing to publish ${input.resolvedTargetSha}: commit is not reachable from trusted master history (${input.masterHeadSha}).`,
    };
  }

  if (!input.hasIntegratedContract) {
    return {
      allowed: false,
      shouldPublish: false,
      targetSha: input.resolvedTargetSha,
      publishMode: input.masterConfig.mode,
      targetRef: input.targetRefInput || input.resolvedTargetSha,
      requireCleanWorktree: true,
      reason: `Refusing to publish ${input.resolvedTargetSha}: commit predates Issue #20 integrated Pages support (missing scripts/lib/pages-contract.json v1). Live site remains unchanged.`,
    };
  }

  if (input.masterConfig.mode === 'pinned') {
    if (input.resolvedTargetSha !== input.masterConfig.pinnedSha) {
      return {
        allowed: false,
        shouldPublish: false,
        targetSha: input.resolvedTargetSha,
        publishMode: 'pinned',
        targetRef: input.targetRefInput || input.resolvedTargetSha,
        requireCleanWorktree: true,
        reason: `Site is pinned to ${input.masterConfig.pinnedSha}, which does not match requested target ${input.resolvedTargetSha}. Update .github/pages-publish.json on master first.`,
      };
    }

    return {
      allowed: true,
      shouldPublish: true,
      targetSha: input.resolvedTargetSha,
      publishMode: 'pinned',
      targetRef: input.targetRefInput.trim() || input.masterConfig.pinnedSha,
      requireCleanWorktree: true,
      reason: `Pinned mode matches target ${input.resolvedTargetSha}; validating and publishing pinned commit via trusted master workflow.`,
    };
  }

  // workflow_dispatch in auto mode
  if (input.resolvedTargetSha !== input.masterHeadSha) {
    return {
      allowed: false,
      shouldPublish: false,
      targetSha: input.resolvedTargetSha,
      publishMode: 'auto',
      targetRef: input.targetRefInput.trim() || input.resolvedTargetSha,
      requireCleanWorktree: true,
      reason: `Site is in "auto" mode; refusing to deploy older commit ${input.resolvedTargetSha} (master HEAD is ${input.masterHeadSha}) because the next push to master would overwrite it. Set .github/pages-publish.json on master to mode "pinned" with pinnedSha "${input.resolvedTargetSha}", then re-run workflow_dispatch.`,
    };
  }

  return {
    allowed: true,
    shouldPublish: true,
    targetSha: input.resolvedTargetSha,
    publishMode: 'auto',
    targetRef: input.targetRefInput.trim() || 'master',
    requireCleanWorktree: true,
    reason: `Auto mode on master; manually validating and publishing latest master (${input.resolvedTargetSha}).`,
  };
}

/**
 * `deploy-pages` ジョブ内で `actions/deploy-pages` 実行直前に行う整合性・競合ゲート判定。
 * 計画時のモード・対象 SHA・検証済み artifact の出所・最新 `origin/master` の永続設定および HEAD を照合します。
 */
export function evaluatePreDeployGate(input: PreDeployGateInput): PreDeployGateDecision {
  if (!isFullCommitSha(input.plannedTargetSha) || !isFullCommitSha(input.verifiedSha)) {
    return {
      action: 'fail',
      reason: `Invalid commit SHA metadata (planned="${input.plannedTargetSha}", verified="${input.verifiedSha}").`,
    };
  }

  if (input.verifiedSha !== input.plannedTargetSha) {
    return {
      action: 'fail',
      reason: `Artifact provenance mismatch: verifiedSha (${input.verifiedSha}) !== plannedTargetSha (${input.plannedTargetSha}).`,
    };
  }

  const dirtyCheck = parseStrictVerifiedDirty(input.verifiedDirtyRaw);
  if (!dirtyCheck.ok) {
    return {
      action: 'fail',
      reason: dirtyCheck.reason,
    };
  }

  if (input.verifiedPublishMode !== input.plannedPublishMode) {
    return {
      action: 'fail',
      reason: `Artifact publishMode metadata mismatch: verifiedPublishMode="${String(input.verifiedPublishMode)}" !== plannedPublishMode="${input.plannedPublishMode}".`,
    };
  }

  if (!ARTIFACT_ID_PATTERN.test(input.expectedArtifactId)) {
    return {
      action: 'fail',
      reason: `Missing or invalid CI-recorded artifact ID: "${input.expectedArtifactId}".`,
    };
  }

  if (!ARTIFACT_ID_PATTERN.test(input.actualArtifactId)) {
    return {
      action: 'fail',
      reason: `Missing or invalid deployed run artifact ID: "${input.actualArtifactId}".`,
    };
  }

  if (input.actualArtifactId !== input.expectedArtifactId) {
    return {
      action: 'fail',
      reason: `Artifact ID mismatch: actual deployable artifact (${input.actualArtifactId}) !== CI-recorded artifact (${input.expectedArtifactId}).`,
    };
  }

  if (!SHA256_HEX_PATTERN.test(input.expectedBuildInfoSha256)) {
    return {
      action: 'fail',
      reason: `Missing or invalid CI-recorded build-info.json SHA-256 digest: "${input.expectedBuildInfoSha256}".`,
    };
  }

  if (!SHA256_HEX_PATTERN.test(input.actualBuildInfoSha256)) {
    return {
      action: 'fail',
      reason: `Missing or invalid actual artifact build-info.json SHA-256 digest: "${input.actualBuildInfoSha256}".`,
    };
  }

  if (input.actualBuildInfoSha256 !== input.expectedBuildInfoSha256) {
    return {
      action: 'fail',
      reason: `build-info.json SHA-256 mismatch: actual artifact digest (${input.actualBuildInfoSha256}) !== CI-recorded digest (${input.expectedBuildInfoSha256}).`,
    };
  }

  if (input.actualArtifactBuildInfo.commitSha !== input.plannedTargetSha) {
    return {
      action: 'fail',
      reason: `Actual artifact build-info.json commitSha (${input.actualArtifactBuildInfo.commitSha}) !== plannedTargetSha (${input.plannedTargetSha}).`,
    };
  }

  if (input.actualArtifactBuildInfo.dirty !== false) {
    return {
      action: 'fail',
      reason: `Actual artifact build-info.json reports dirty=${String(input.actualArtifactBuildInfo.dirty)}. Refusing to deploy.`,
    };
  }

  if (input.actualArtifactBuildInfo.publishMode !== input.plannedPublishMode) {
    return {
      action: 'fail',
      reason: `Actual artifact build-info.json publishMode (${input.actualArtifactBuildInfo.publishMode}) !== plannedPublishMode (${input.plannedPublishMode}).`,
    };
  }

  if (input.actualArtifactBuildInfo.npmPublished !== false) {
    return {
      action: 'fail',
      reason: 'Actual artifact build-info.json has unexpected npmPublished !== false.',
    };
  }

  // Live master policy switched mode mid-flight (e.g. auto -> pinned, or pinned -> auto)
  if (input.liveMasterConfig.mode !== input.plannedPublishMode) {
    const detail = `Live master publish mode changed from "${input.plannedPublishMode}" to "${input.liveMasterConfig.mode}" before deploy (target ${input.plannedTargetSha}).`;
    if (input.eventName === 'push' && input.plannedPublishMode === 'auto') {
      return {
        action: 'skip',
        reason: `${detail} Safely skipping stale auto-deploy job.`,
      };
    }
    return {
      action: 'fail',
      reason: `${detail} Aborting manual dispatch to avoid publishing under a stale policy.`,
    };
  }

  if (input.liveMasterConfig.mode === 'pinned') {
    if (input.liveMasterConfig.pinnedSha !== input.plannedTargetSha) {
      return {
        action: 'fail',
        reason: `Live master pinnedSha (${input.liveMasterConfig.pinnedSha}) no longer matches planned target (${input.plannedTargetSha}). Aborting deploy.`,
      };
    }

    return {
      action: 'deploy',
      reason: `Pre-deploy gate passed: live master remains pinned to ${input.plannedTargetSha} with verified artifact ${input.actualArtifactId} (build-info sha256 ${input.actualBuildInfoSha256.slice(0, 12)}...).`,
    };
  }

  // Live master is in auto mode
  if (input.liveMasterHeadSha !== input.plannedTargetSha) {
    const detail = `Target ${input.plannedTargetSha} has been superseded by newer master HEAD ${input.liveMasterHeadSha}.`;
    if (input.eventName === 'push') {
      return {
        action: 'skip',
        reason: `${detail} Safely skipping superseded auto-deploy job so newer master is not overwritten.`,
      };
    }
    return {
      action: 'fail',
      reason: `${detail} Re-run workflow_dispatch on latest master to publish ${input.liveMasterHeadSha}.`,
    };
  }

  return {
    action: 'deploy',
    reason: `Pre-deploy gate passed: live master is in auto mode at ${input.plannedTargetSha} with verified artifact ${input.actualArtifactId} (build-info sha256 ${input.actualBuildInfoSha256.slice(0, 12)}...).`,
  };
}
