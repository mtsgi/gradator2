import { describe, expect, it } from 'vitest';
import { useGestureTransactions } from './useGestureTransactions.ts';
import { useGradientState, type GradientCommitEvent } from './useGradientState.ts';

describe('useGestureTransactions', () => {
  it('cleans up active gestures on normal commit/cancel without leaking entries', () => {
    const commits: GradientCommitEvent[] = [];
    const state = useGradientState({ onCommit: (e) => commits.push(e) });
    const tracker = useGestureTransactions({
      commitPending: state.commitPending,
      cancelPending: state.cancelPending,
    });

    tracker.runLive(1, 'set-angle', (opts) => state.setAngleDegrees(180, opts));
    expect(tracker.getActiveCount()).toBe(1);
    expect(tracker.getSupersededCount()).toBe(0);

    expect(tracker.commit('set-angle', 1)).toBe(true);
    expect(tracker.getActiveCount()).toBe(0);
    expect(tracker.getSupersededCount()).toBe(0);
    expect(commits).toHaveLength(1);

    tracker.runLive(2, 'set-angle', (opts) => state.setAngleDegrees(240, opts));
    expect(tracker.cancel('set-angle', 2)).toBe(true);
    expect(tracker.getActiveCount()).toBe(0);
    expect(state.angleDegrees.value).toBe(180);
    expect(commits).toHaveLength(1);
  });

  it('rejects delayed live/commit/cancel from a superseded gesture even after 100+ subsequent operations', () => {
    const commits: GradientCommitEvent[] = [];
    const state = useGradientState({ onCommit: (e) => commits.push(e) });
    const tracker = useGestureTransactions({
      commitPending: state.commitPending,
      cancelPending: state.cancelPending,
    });

    // Gesture 1 starts and never finishes before being superseded
    tracker.runLive(1, 'set-angle', (opts) => state.setAngleDegrees(45, opts));
    expect(state.angleDegrees.value).toBe(45);

    // Run 100 distinct gestures (exceeding #18's 64-entry map cap)
    for (let id = 2; id <= 101; id += 1) {
      tracker.runLive(id, 'set-angle', (opts) => state.setAngleDegrees((id * 3) % 360, opts));
      tracker.commit('set-angle', id);
    }

    const angleBeforeStale = state.angleDegrees.value;
    const commitsBeforeStale = commits.length;

    // Delayed live update from old Gesture 1 must NOT reopen or overwrite state
    const staleLive = tracker.runLive(1, 'set-angle', (opts) => state.setAngleDegrees(300, opts));
    expect(staleLive).toBeNull();
    expect(state.angleDegrees.value).toBe(angleBeforeStale);
    expect(state.hasPendingCommit.value).toBe(false);

    // Start a fresh active gesture 200
    tracker.runLive(200, 'set-angle', (opts) => state.setAngleDegrees(120, opts));
    expect(state.hasPendingCommit.value).toBe(true);

    // Delayed cancel from old Gesture 1 must NOT cancel Gesture 200 and cleans up superseded entry
    expect(tracker.cancel('set-angle', 1)).toBe(false);
    expect(state.hasPendingCommit.value).toBe(true);
    expect(state.angleDegrees.value).toBe(120);
    expect(tracker.getSupersededCount()).toBe(0);

    // Gesture 200 commits cleanly
    expect(tracker.commit('set-angle', 200)).toBe(true);
    expect(commits.length).toBe(commitsBeforeStale + 1);
  });

  it('supersedes active live gestures when a discrete operation runs', () => {
    const state = useGradientState();
    const tracker = useGestureTransactions({
      commitPending: state.commitPending,
      cancelPending: state.cancelPending,
    });

    tracker.runLive(10, 'set-angle', (opts) => state.setAngleDegrees(90, opts));
    tracker.runDiscrete(() => state.setRepeating(true));

    expect(state.angleDegrees.value).toBe(90);
    expect(state.gradient.value.repeating).toBe(true);
    expect(state.hasPendingCommit.value).toBe(false);

    // Late live & cancel from gesture 10 are ignored
    expect(tracker.runLive(10, 'set-angle', (opts) => state.setAngleDegrees(270, opts))).toBeNull();
    expect(tracker.cancel('set-angle', 10)).toBe(false);
    expect(state.angleDegrees.value).toBe(90);
  });
});
