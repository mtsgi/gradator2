import { describe, expect, it } from 'vitest';
import {
  classifyTargetRefInput,
  evaluateDeployPlan,
  evaluatePreDeployGate,
} from './deploy-policy.ts';
import type { PagesPublishConfig } from './publish-config.ts';

const SHA_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const SHA_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const SHA_C = 'cccccccccccccccccccccccccccccccccccccccc';

const AUTO_CONFIG: PagesPublishConfig = { version: 1, mode: 'auto', pinnedSha: null };
const PINNED_A_CONFIG: PagesPublishConfig = { version: 1, mode: 'pinned', pinnedSha: SHA_A };
const PINNED_B_CONFIG: PagesPublishConfig = { version: 1, mode: 'pinned', pinnedSha: SHA_B };

describe('classifyTargetRefInput', () => {
  it('classifies empty, commit SHA, and valid tags cleanly', () => {
    expect(classifyTargetRefInput('')).toEqual({ kind: 'empty' });
    expect(classifyTargetRefInput('   ')).toEqual({ kind: 'empty' });
    expect(classifyTargetRefInput(SHA_A)).toEqual({ kind: 'sha', value: SHA_A });
    expect(classifyTargetRefInput('6343311')).toEqual({ kind: 'sha', value: '6343311' });
    expect(classifyTargetRefInput('v0.1.0')).toEqual({ kind: 'tag', tagName: 'v0.1.0' });
    expect(classifyTargetRefInput('refs/tags/v0.1.0')).toEqual({
      kind: 'tag',
      tagName: 'v0.1.0',
    });
  });

  it('rejects branches, symbolic refs, relative refs, and flag injection', () => {
    for (const bad of [
      'master',
      'main',
      'HEAD',
      'HEAD~1',
      'master^',
      'refs/heads/master',
      'refs/remotes/origin/master',
      'origin/feat',
      'a..b',
      '--all',
      'v1 0',
    ]) {
      expect(classifyTargetRefInput(bad).kind, `Expected invalid for "${bad}"`).toBe('invalid');
    }
  });
});

describe('evaluateDeployPlan', () => {
  it('never publishes on pull_request and validates pinnedSha reachability/compatibility', () => {
    const normalPr = evaluateDeployPlan({
      eventName: 'pull_request',
      gitRef: 'refs/pull/42/merge',
      headSha: SHA_B,
      masterHeadSha: SHA_A,
      masterConfig: AUTO_CONFIG,
      targetRefInput: '',
      resolvedTargetSha: SHA_B,
      isTargetAncestorOfMaster: false,
      hasIntegratedContract: true,
    });
    expect(normalPr.allowed).toBe(true);
    expect(normalPr.shouldPublish).toBe(false);
    expect(normalPr.publishMode).toBe('pr');

    const badPinnedPr = evaluateDeployPlan({
      eventName: 'pull_request',
      gitRef: 'refs/pull/43/merge',
      headSha: SHA_B,
      masterHeadSha: SHA_A,
      masterConfig: PINNED_A_CONFIG,
      targetRefInput: '',
      resolvedTargetSha: SHA_B,
      isTargetAncestorOfMaster: false,
      hasIntegratedContract: true,
      isPinnedShaAncestorOfMaster: true,
      pinnedShaHasIntegratedContract: false,
    });
    expect(badPinnedPr.allowed).toBe(false);
    expect(badPinnedPr.reason).toMatch(/#20/i);
  });

  it('publishes master push in auto mode and keeps CI-only on master push in pinned mode', () => {
    const autoPush = evaluateDeployPlan({
      eventName: 'push',
      gitRef: 'refs/heads/master',
      headSha: SHA_B,
      masterHeadSha: SHA_B,
      masterConfig: AUTO_CONFIG,
      targetRefInput: '',
      resolvedTargetSha: SHA_B,
      isTargetAncestorOfMaster: true,
      hasIntegratedContract: true,
    });
    expect(autoPush.allowed).toBe(true);
    expect(autoPush.shouldPublish).toBe(true);
    expect(autoPush.publishMode).toBe('auto');
    expect(autoPush.requireCleanWorktree).toBe(true);

    const pinnedPush = evaluateDeployPlan({
      eventName: 'push',
      gitRef: 'refs/heads/master',
      headSha: SHA_B,
      masterHeadSha: SHA_B,
      masterConfig: PINNED_A_CONFIG,
      targetRefInput: '',
      resolvedTargetSha: SHA_B,
      isTargetAncestorOfMaster: true,
      hasIntegratedContract: true,
      isPinnedShaAncestorOfMaster: true,
      pinnedShaHasIntegratedContract: true,
    });
    expect(pinnedPush.allowed).toBe(true);
    expect(pinnedPush.shouldPublish).toBe(false);
    expect(pinnedPush.targetSha).toBe(SHA_B);
  });

  it('enforces trusted master, ancestry, #20 contract, and Auto/Pinned alignment on workflow_dispatch', () => {
    // Non-master dispatch rejected
    const nonMaster = evaluateDeployPlan({
      eventName: 'workflow_dispatch',
      gitRef: 'refs/heads/feat/untrusted',
      headSha: SHA_B,
      masterHeadSha: SHA_B,
      masterConfig: AUTO_CONFIG,
      targetRefInput: '',
      resolvedTargetSha: SHA_B,
      isTargetAncestorOfMaster: true,
      hasIntegratedContract: true,
    });
    expect(nonMaster.allowed).toBe(false);

    // Unreachable / fork commit rejected
    const unreachable = evaluateDeployPlan({
      eventName: 'workflow_dispatch',
      gitRef: 'refs/heads/master',
      headSha: SHA_B,
      masterHeadSha: SHA_B,
      masterConfig: PINNED_A_CONFIG,
      targetRefInput: SHA_C,
      resolvedTargetSha: SHA_C,
      isTargetAncestorOfMaster: false,
      hasIntegratedContract: true,
    });
    expect(unreachable.allowed).toBe(false);
    expect(unreachable.reason).toMatch(/reachable/i);

    // Pre-#20 commit rejected cleanly without mixing commits
    const pre20 = evaluateDeployPlan({
      eventName: 'workflow_dispatch',
      gitRef: 'refs/heads/master',
      headSha: SHA_B,
      masterHeadSha: SHA_B,
      masterConfig: PINNED_A_CONFIG,
      targetRefInput: SHA_A,
      resolvedTargetSha: SHA_A,
      isTargetAncestorOfMaster: true,
      hasIntegratedContract: false,
    });
    expect(pre20.allowed).toBe(false);
    expect(pre20.reason).toMatch(/predates Issue #20/i);

    // Past SHA rejected in auto mode (must pin first)
    const pastInAuto = evaluateDeployPlan({
      eventName: 'workflow_dispatch',
      gitRef: 'refs/heads/master',
      headSha: SHA_B,
      masterHeadSha: SHA_B,
      masterConfig: AUTO_CONFIG,
      targetRefInput: SHA_A,
      resolvedTargetSha: SHA_A,
      isTargetAncestorOfMaster: true,
      hasIntegratedContract: true,
    });
    expect(pastInAuto.allowed).toBe(false);
    expect(pastInAuto.reason).toMatch(/pinned/i);

    // Mismatched SHA rejected in pinned mode
    const mismatchPinned = evaluateDeployPlan({
      eventName: 'workflow_dispatch',
      gitRef: 'refs/heads/master',
      headSha: SHA_C,
      masterHeadSha: SHA_C,
      masterConfig: PINNED_A_CONFIG,
      targetRefInput: SHA_B,
      resolvedTargetSha: SHA_B,
      isTargetAncestorOfMaster: true,
      hasIntegratedContract: true,
    });
    expect(mismatchPinned.allowed).toBe(false);
    expect(mismatchPinned.reason).toMatch(/does not match/i);

    // Matching pinned SHA succeeds
    const validPinned = evaluateDeployPlan({
      eventName: 'workflow_dispatch',
      gitRef: 'refs/heads/master',
      headSha: SHA_C,
      masterHeadSha: SHA_C,
      masterConfig: PINNED_A_CONFIG,
      targetRefInput: 'v0.1.0',
      resolvedTargetSha: SHA_A,
      isTargetAncestorOfMaster: true,
      hasIntegratedContract: true,
    });
    expect(validPinned.allowed).toBe(true);
    expect(validPinned.shouldPublish).toBe(true);
    expect(validPinned.publishMode).toBe('pinned');
    expect(validPinned.targetSha).toBe(SHA_A);
    expect(validPinned.targetRef).toBe('v0.1.0');
  });
});

describe('evaluatePreDeployGate (concurrency, order reversal, pin/repin/resume races)', () => {
  const baseGate = {
    eventName: 'push' as const,
    plannedPublishMode: 'auto' as const,
    plannedTargetSha: SHA_A,
    verifiedSha: SHA_A,
    verifiedDirty: false,
    artifactId: '12345',
    buildInfoSha256: 'deadbeef',
    liveMasterConfig: AUTO_CONFIG,
    liveMasterHeadSha: SHA_A,
  };

  it('approves deployment when planned, verified, and live master state all align cleanly', () => {
    const res = evaluatePreDeployGate(baseGate);
    expect(res.action).toBe('deploy');
  });

  it('prevents older auto job finishing after newer commit from overwriting latest master (order reversal)', () => {
    const res = evaluatePreDeployGate({
      ...baseGate,
      plannedTargetSha: SHA_A,
      verifiedSha: SHA_A,
      liveMasterHeadSha: SHA_B,
    });
    expect(res.action).toBe('skip');
    expect(res.reason).toMatch(/superseded/i);
  });

  it('prevents stale queued auto push job from overwriting after master switched to pinned', () => {
    const res = evaluatePreDeployGate({
      ...baseGate,
      liveMasterConfig: PINNED_A_CONFIG,
      liveMasterHeadSha: SHA_B,
    });
    expect(res.action).toBe('skip');
    expect(res.reason).toMatch(/changed from "auto" to "pinned"/i);
  });

  it('fails manual dispatch if pinnedSha was repinned to another commit mid-flight', () => {
    const res = evaluatePreDeployGate({
      ...baseGate,
      eventName: 'workflow_dispatch',
      plannedPublishMode: 'pinned',
      plannedTargetSha: SHA_A,
      verifiedSha: SHA_A,
      liveMasterConfig: PINNED_B_CONFIG,
      liveMasterHeadSha: SHA_C,
    });
    expect(res.action).toBe('fail');
    expect(res.reason).toMatch(/no longer matches/i);
  });

  it('fails manual pinned dispatch if master resumed auto mode mid-flight', () => {
    const res = evaluatePreDeployGate({
      ...baseGate,
      eventName: 'workflow_dispatch',
      plannedPublishMode: 'pinned',
      plannedTargetSha: SHA_A,
      verifiedSha: SHA_A,
      liveMasterConfig: AUTO_CONFIG,
      liveMasterHeadSha: SHA_C,
    });
    expect(res.action).toBe('fail');
    expect(res.reason).toMatch(/changed from "pinned" to "auto"/i);
  });

  it('rejects dirty artifacts or artifact SHA provenance mismatches', () => {
    expect(
      evaluatePreDeployGate({
        ...baseGate,
        verifiedDirty: true,
      }).action,
    ).toBe('fail');

    expect(
      evaluatePreDeployGate({
        ...baseGate,
        verifiedSha: SHA_B,
      }).action,
    ).toBe('fail');

    expect(
      evaluatePreDeployGate({
        ...baseGate,
        artifactId: '',
      }).action,
    ).toBe('fail');
  });
});
