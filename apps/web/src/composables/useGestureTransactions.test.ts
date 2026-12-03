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

  it('isolates distinct gestures sharing the same operationKey so canceling gesture 2 never rolls back gesture 1', () => {
    const commits: GradientCommitEvent[] = [];
    const state = useGradientState({ onCommit: (e) => commits.push(e) });
    const tracker = useGestureTransactions({
      commitPending: state.commitPending,
      cancelPending: state.cancelPending,
    });

    // 1. Angle: Canvas gesture 1 drags 135 -> 90 (live)
    const g1 = tracker.runLive(1, 'set-angle', (opts) => state.setAngleDegrees(90, opts));
    expect(g1?.ok && g1.transactionId).toBeTruthy();
    expect(state.angleDegrees.value).toBe(90);
    expect(commits).toHaveLength(0);

    // 2. AngleDial gesture 2 starts on SAME operationKey 'set-angle' -> commits gesture 1 (90deg) and starts new tx
    const g2 = tracker.runLive(2, 'set-angle', (opts) => state.setAngleDegrees(180, opts));
    expect(g2?.ok && g2.transactionId).toBeTruthy();
    expect(g2?.ok && g1?.ok && g2.transactionId !== g1.transactionId).toBe(true);
    expect(commits).toHaveLength(1);
    expect(state.angleDegrees.value).toBe(180);

    // 3. Canceling gesture 2 reverts ONLY to gesture 1's committed 90deg (NOT original 135deg)
    expect(tracker.cancel('set-angle', 2)).toBe(true);
    expect(state.angleDegrees.value).toBe(90);
    expect(commits).toHaveLength(1);

    // 4. Delayed live/commit/cancel from superseded gesture 1 and closed gesture 2 are ignored
    expect(tracker.runLive(1, 'set-angle', (opts) => state.setAngleDegrees(270, opts))).toBeNull();
    expect(tracker.cancel('set-angle', 1)).toBe(false);
    expect(tracker.runLive(2, 'set-angle', (opts) => state.setAngleDegrees(300, opts))).toBeNull();
    expect(state.angleDegrees.value).toBe(90);

    // 5. Same isolation for stop position crossing: Canvas stop-1 (0 -> 60) vs StopTrack stop-1 (60 -> 80 then cancel)
    state.addColorStopAt(50); // [stop-1@0%, stop-3@50%, stop-2@100%]
    const commitsBeforeStops = commits.length;

    const s1 = tracker.runLive(11, 'stop-position:stop-1', (opts) =>
      state.setStopPositionAndOrder('stop-1', 60, opts),
    );
    expect(s1?.ok).toBe(true);
    expect(state.colorStops.value.map((s) => s.id)).toEqual(['stop-3', 'stop-1', 'stop-2']);

    const s2 = tracker.runLive(12, 'stop-position:stop-1', (opts) =>
      state.setStopPositionAndOrder('stop-1', 10, opts),
    );
    expect(s2?.ok && s1?.ok && s2.transactionId !== s1.transactionId).toBe(true);
    expect(commits.length).toBe(commitsBeforeStops + 1);
    expect(state.colorStops.value.map((s) => s.id)).toEqual(['stop-1', 'stop-3', 'stop-2']);

    // Cancel s2 -> restores s1's committed 60% and crossed order [stop-3, stop-1, stop-2]
    expect(tracker.cancel('stop-position:stop-1', 12)).toBe(true);
    expect(state.colorStops.value.map((s) => s.id)).toEqual(['stop-3', 'stop-1', 'stop-2']);
    expect(state.colorStops.value[1].position).toEqual({ unit: '%', value: 60 });
  });
});
