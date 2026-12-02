import {
  angle,
  createColorStop,
  createLinearGradient,
  hsl,
  linearAngleDirection,
  percentage,
  srgb,
} from '@gradator/core';
import { effectScope } from 'vue';
import { describe, expect, it } from 'vitest';
import { withColorAlpha } from '../lib/color-adapter.ts';
import {
  createDefaultPocGradient,
  isSameGradient,
  useGradientState,
  type GradientCommitEvent,
} from './useGradientState.ts';

describe('useGradientState', () => {
  it('initializes with a valid default 2-stop gradient containing both srgb and hsl stops', () => {
    const state = useGradientState();

    expect(state.gradient.value.kind).toBe('linear');
    expect(state.gradient.value.repeating).toBe(false);
    expect(state.colorStops.value).toHaveLength(2);
    expect(state.colorStops.value[0].color.space).toBe('srgb');
    expect(state.colorStops.value[1].color.space).toBe('hsl');
    expect(state.validation.value.valid).toBe(true);
    expect(state.validation.value.warnings).toEqual([]);
    expect(state.functionName.value).toBe('linear-gradient');
    expect(state.serializedCss.value).toContain('linear-gradient(135deg,');
    expect(state.declaration.value.ok).toBe(true);
  });

  it('maintains shallowRef identity on no-op discrete updates', () => {
    const commits: GradientCommitEvent[] = [];
    const state = useGradientState({
      onCommit: (event) => commits.push(event),
    });

    const initialRef = state.gradient.value;
    state.setRepeating(false);
    expect(state.gradient.value).toBe(initialRef);
    expect(commits).toHaveLength(0);
    expect(state.commitCount.value).toBe(0);

    state.setAngleDegrees(135, { commit: true });
    expect(state.gradient.value).toBe(initialRef);
    expect(commits).toHaveLength(0);
  });

  it('coalesces live edits into a single commit and avoids double-firing', () => {
    const commits: GradientCommitEvent[] = [];
    const state = useGradientState({
      onCommit: (event) => commits.push(event),
    });

    const startSnapshot = state.gradient.value;
    const first = state.setAngleDegrees(150, { commit: false });
    if (!first.ok || first.transactionId === undefined) {
      throw new Error('Expected live transaction id');
    }
    state.setAngleDegrees(180, { commit: false, transactionId: first.transactionId });
    state.setAngleDegrees(210, { commit: false, transactionId: first.transactionId });

    expect(state.hasPendingCommit.value).toBe(true);
    expect(state.activeTransaction.value).toEqual({
      id: first.transactionId,
      operationKey: 'set-angle',
    });
    expect(state.angleDegrees.value).toBe(210);
    expect(commits).toHaveLength(0);

    expect(
      state.commitPending({ operationKey: 'set-angle', transactionId: first.transactionId }),
    ).toBe(true);
    expect(state.hasPendingCommit.value).toBe(false);
    expect(state.activeTransaction.value).toBeNull();
    expect(commits).toHaveLength(1);
    expect(commits[0].previous).toBe(startSnapshot);
    expect(commits[0].current).toBe(state.gradient.value);
    expect(state.commitCount.value).toBe(1);

    // Calling commitPending again is a strict no-op
    expect(
      state.commitPending({ operationKey: 'set-angle', transactionId: first.transactionId }),
    ).toBe(false);
    expect(commits).toHaveLength(1);
    expect(state.commitCount.value).toBe(1);
  });

  it('detects structural value no-op when live edits return to the starting value', () => {
    const commits: GradientCommitEvent[] = [];
    const state = useGradientState({
      onCommit: (event) => commits.push(event),
    });

    const startSnapshot = state.gradient.value;
    state.setAngleDegrees(200, { commit: false });
    state.setAngleDegrees(135, { commit: false });

    // Even though gradient.value is a distinct object reference, values match startSnapshot
    expect(state.gradient.value).not.toBe(startSnapshot);
    expect(isSameGradient(startSnapshot, state.gradient.value)).toBe(true);

    expect(state.commitPending('set-angle')).toBe(false);
    expect(state.hasPendingCommit.value).toBe(false);
    expect(commits).toHaveLength(0);
    expect(state.commitCount.value).toBe(0);
  });

  it('restores the starting snapshot without committing on matching cancelPending', () => {
    const commits: GradientCommitEvent[] = [];
    const state = useGradientState({
      onCommit: (event) => commits.push(event),
    });

    const startSnapshot = state.gradient.value;
    const res = state.setStopColor('stop-start', srgb(255, 0, 0, 1), {
      commit: false,
      operationKey: 'stop-color:stop-start:area',
    });
    if (!res.ok) {
      throw new Error('Expected live stop-color update to succeed');
    }
    expect(state.hasPendingCommit.value).toBe(true);
    expect(state.serializedCss.value).toContain('rgb(255 0 0)');

    expect(
      state.cancelPending({
        operationKey: 'stop-color:stop-start:area',
        transactionId: res.transactionId,
      }),
    ).toBe(true);
    expect(state.hasPendingCommit.value).toBe(false);
    expect(state.gradient.value).toBe(startSnapshot);
    expect(commits).toHaveLength(0);
    expect(state.commitCount.value).toBe(0);
    expect(state.cancelPending('stop-color:stop-start:area')).toBe(false);
  });

  it('ignores delayed commit/cancel/live events from superseded or unrelated operations', () => {
    const commits: GradientCommitEvent[] = [];
    const state = useGradientState({
      onCommit: (event) => commits.push(event),
    });

    // Start operation A (stop-start color area)
    const txA = state.setStopColor('stop-start', srgb(255, 0, 0, 1), {
      commit: false,
      operationKey: 'stop-color:stop-start:area',
    });
    if (!txA.ok || txA.transactionId === undefined) {
      throw new Error('Expected txA id');
    }

    // Intersecting operation B (angle slider) flushes A and opens pending tx B
    const txB = state.setAngleDegrees(200, { commit: false });
    if (!txB.ok || txB.transactionId === undefined) {
      throw new Error('Expected txB id');
    }
    expect(commits).toHaveLength(1);
    expect(commits[0].reason).toBe('stop-color:stop-start:area');
    expect(state.activeTransaction.value).toEqual({
      id: txB.transactionId,
      operationKey: 'set-angle',
    });

    // Delayed cancel, commit, and live update from A must NOT disturb pending tx B
    expect(state.cancelPending('stop-color:stop-start:area')).toBe(false);
    expect(
      state.cancelPending({
        operationKey: 'stop-color:stop-start:area',
        transactionId: txA.transactionId,
      }),
    ).toBe(false);
    expect(state.commitPending('stop-color:stop-start:area')).toBe(false);
    state.setStopColor('stop-start', srgb(0, 255, 0, 1), {
      commit: false,
      operationKey: 'stop-color:stop-start:area',
      transactionId: txA.transactionId,
    });

    // Pending tx B remains completely intact
    expect(state.hasPendingCommit.value).toBe(true);
    expect(state.angleDegrees.value).toBe(200);
    expect(state.serializedCss.value).toContain('rgb(255 0 0)');
    expect(commits).toHaveLength(1);

    // Committing B succeeds cleanly
    expect(
      state.commitPending({ operationKey: 'set-angle', transactionId: txB.transactionId }),
    ).toBe(true);
    expect(commits).toHaveLength(2);
    expect(commits[1].reason).toBe('set-angle');

    // Delayed events with stale transactionId for the SAME operationKey must also be ignored
    const txAngle1 = state.setAngleDegrees(210, { commit: false });
    if (!txAngle1.ok || txAngle1.transactionId === undefined) {
      throw new Error('Expected txAngle1 id');
    }
    // Discrete operation flushes txAngle1
    state.setRepeating(true);
    expect(commits).toHaveLength(4);

    // New transaction on the same operationKey 'set-angle'
    const txAngle2 = state.setAngleDegrees(250, { commit: false });
    if (!txAngle2.ok || txAngle2.transactionId === undefined) {
      throw new Error('Expected txAngle2 id');
    }
    expect(txAngle2.transactionId).not.toBe(txAngle1.transactionId);

    // Stale cancel/commit referencing txAngle1 must NOT touch txAngle2
    expect(
      state.cancelPending({ operationKey: 'set-angle', transactionId: txAngle1.transactionId }),
    ).toBe(false);
    expect(
      state.commitPending({ operationKey: 'set-angle', transactionId: txAngle1.transactionId }),
    ).toBe(false);
    expect(state.hasPendingCommit.value).toBe(true);
    expect(state.angleDegrees.value).toBe(250);

    // Matching txAngle2 commits cleanly
    expect(
      state.commitPending({ operationKey: 'set-angle', transactionId: txAngle2.transactionId }),
    ).toBe(true);
    expect(commits).toHaveLength(5);
  });

  it('prevents delayed live updates from reopening, committing, or canceling transactions while allowing the next operation on the same control', () => {
    const commits: GradientCommitEvent[] = [];
    const state = useGradientState({
      onCommit: (event) => commits.push(event),
    });

    // 1. Operation A starts (stop-start color area)
    const txA = state.setStopColor('stop-start', srgb(220, 40, 40, 1), {
      commit: false,
      operationKey: 'stop-color:stop-start:area',
    });
    if (!txA.ok || txA.transactionId === undefined) {
      throw new Error('Expected txA id');
    }

    // 2. Operation B starts (stop-start position) -> flushes A and opens tx B
    const txB = state.setStopPosition('stop-start', 35, {
      commit: false,
      operationKey: 'stop-position:stop-start',
    });
    if (!txB.ok || txB.transactionId === undefined) {
      throw new Error('Expected txB id');
    }
    expect(commits).toHaveLength(1);
    expect(state.activeTransaction.value).toEqual({
      id: txB.transactionId,
      operationKey: 'stop-position:stop-start',
    });

    // 3. Delayed live update from A arrives with txA.transactionId -> rejected, B stays active
    const staleLiveDuringB = state.setStopColor('stop-start', srgb(0, 0, 0, 1), {
      commit: false,
      operationKey: 'stop-color:stop-start:area',
      transactionId: txA.transactionId,
    });
    if (!staleLiveDuringB.ok) {
      throw new Error('Expected stale live result to be ok no-op');
    }
    expect(staleLiveDuringB.transactionId).toBeUndefined();
    expect(state.serializedCss.value).toContain('rgb(220 40 40) 35%');
    expect(state.activeTransaction.value).toEqual({
      id: txB.transactionId,
      operationKey: 'stop-position:stop-start',
    });
    expect(commits).toHaveLength(1);

    // Delayed commit / cancel from A must not touch B
    expect(
      state.commitPending({
        operationKey: 'stop-color:stop-start:area',
        transactionId: txA.transactionId,
      }),
    ).toBe(false);
    expect(
      state.cancelPending({
        operationKey: 'stop-color:stop-start:area',
        transactionId: txA.transactionId,
      }),
    ).toBe(false);
    expect(state.hasPendingCommit.value).toBe(true);

    // 4. Operation B commits cleanly
    expect(
      state.commitPending({
        operationKey: 'stop-position:stop-start',
        transactionId: txB.transactionId,
      }),
    ).toBe(true);
    expect(commits).toHaveLength(2);
    expect(state.hasPendingCommit.value).toBe(false);
    expect(state.activeTransaction.value).toBeNull();

    // 5. Delayed live update from A arriving even after B finishes must NOT reopen a transaction
    const staleLiveAfterB = state.setStopColor('stop-start', srgb(10, 20, 30, 1), {
      commit: false,
      operationKey: 'stop-color:stop-start:area',
      transactionId: txA.transactionId,
    });
    if (!staleLiveAfterB.ok) {
      throw new Error('Expected stale live result after B to be ok no-op');
    }
    expect(staleLiveAfterB.transactionId).toBeUndefined();
    expect(state.hasPendingCommit.value).toBe(false);
    expect(state.activeTransaction.value).toBeNull();
    expect(state.serializedCss.value).toContain('rgb(220 40 40) 35%');
    expect(commits).toHaveLength(2);

    // 6. Next fresh operation on the same control A starts and commits normally
    const txANext = state.setStopColor('stop-start', srgb(20, 180, 90, 1), {
      commit: false,
      operationKey: 'stop-color:stop-start:area',
    });
    if (!txANext.ok || txANext.transactionId === undefined) {
      throw new Error('Expected txANext id');
    }
    expect(txANext.transactionId).not.toBe(txA.transactionId);
    expect(state.hasPendingCommit.value).toBe(true);
    expect(state.serializedCss.value).toContain('rgb(20 180 90) 35%');

    expect(
      state.commitPending({
        operationKey: 'stop-color:stop-start:area',
        transactionId: txANext.transactionId,
      }),
    ).toBe(true);
    expect(commits).toHaveLength(3);
    expect(state.hasPendingCommit.value).toBe(false);
  });

  it('commits pending live edits automatically on scope disposal (unmount) without double-firing', () => {
    const commits: GradientCommitEvent[] = [];
    const scope = effectScope();
    let capturedState: ReturnType<typeof useGradientState> | undefined;

    scope.run(() => {
      const state = useGradientState({
        initialGradient: createDefaultPocGradient(),
        onCommit: (event) => commits.push(event),
      });
      capturedState = state;
      state.setStopColor('stop-end', hsl(120, 60, 45, 1), { commit: false });
      expect(commits).toHaveLength(0);
    });

    scope.stop();
    expect(commits).toHaveLength(1);
    expect(commits[0].reason).toBe('dispose');

    // Any delayed commit/cancel after unmount is a safe no-op
    expect(capturedState?.commitPending('stop-color:stop-end')).toBe(false);
    expect(capturedState?.cancelPending('stop-color:stop-end')).toBe(false);
    expect(commits).toHaveLength(1);
  });

  it('preserves untouched warnings, channel values, and object references during targeted edits', () => {
    const initialStopStart = createColorStop({
      id: 'stop-start',
      color: srgb(300, 10, 20, 1), // COLOR_CHANNEL_OUT_OF_RANGE warning (still valid)
      position: percentage(80), // UNORDERED_STOPS warning with stop-end
    });
    const initialStopEnd = createColorStop({
      id: 'stop-end',
      color: hsl(400, 120, 50, 1), // COLOR_CHANNEL_OUT_OF_RANGE warnings (still valid)
      position: percentage(20),
    });
    const initialDirection = linearAngleDirection(angle(450, 'deg')); // UNNORMALIZED_ANGLE warning
    const initialWithWarnings = createLinearGradient({
      id: 'warn-gradient',
      repeating: false,
      direction: initialDirection,
      stops: [initialStopStart, initialStopEnd],
    });

    const state = useGradientState({ initialGradient: initialWithWarnings });
    expect(state.validation.value.valid).toBe(true);
    expect(state.validation.value.warnings.length).toBeGreaterThan(0);

    // 1. Editing stop-start position must NOT implicitly normalize direction, stop-start.color, or stop-end
    state.setStopPosition('stop-start', 50, { commit: true });
    const afterPos = state.gradient.value;
    if (afterPos.kind !== 'linear') {
      throw new Error('Expected linear gradient');
    }
    expect(afterPos.direction).toBe(initialDirection);
    expect(afterPos.direction).toEqual(linearAngleDirection(angle(450, 'deg')));
    expect(afterPos.stops[0].kind === 'color' ? afterPos.stops[0].color : null).toBe(
      initialStopStart.color,
    );
    expect(afterPos.stops[1]).toBe(initialStopEnd);

    // 2. Alpha-only update on stop-start preserves out-of-range r=300, direction, and stop-end reference
    const currentStartColor = afterPos.stops[0].kind === 'color' ? afterPos.stops[0].color : null;
    if (currentStartColor === null) {
      throw new Error('Expected color stop');
    }
    state.setStopColor('stop-start', withColorAlpha(currentStartColor, 0.5), { commit: true });
    const afterAlpha = state.gradient.value;
    if (afterAlpha.kind !== 'linear') {
      throw new Error('Expected linear gradient');
    }
    expect(afterAlpha.direction).toBe(initialDirection);
    expect(afterAlpha.stops[0].kind === 'color' ? afterAlpha.stops[0].color : null).toEqual(
      srgb(300, 10, 20, 0.5),
    );
    expect(afterAlpha.stops[1]).toBe(initialStopEnd);

    // 3. Toggling repeating preserves direction and stops array reference
    const stopsBeforeRepeating = afterAlpha.stops;
    state.setRepeating(true);
    const afterRepeating = state.gradient.value;
    if (afterRepeating.kind !== 'linear') {
      throw new Error('Expected linear gradient');
    }
    expect(afterRepeating.direction).toBe(initialDirection);
    expect(afterRepeating.stops).toBe(stopsBeforeRepeating);

    // 4. Editing angle normalizes ONLY the edited angle (450 -> 90) while keeping stops reference untouched
    state.setAngleDegrees(450, { commit: true });
    const afterAngle = state.gradient.value;
    if (afterAngle.kind !== 'linear') {
      throw new Error('Expected linear gradient');
    }
    expect(afterAngle.direction).toEqual(linearAngleDirection(angle(90, 'deg')));
    expect(afterAngle.stops).toBe(stopsBeforeRepeating);
    expect(afterAngle.stops[1]).toBe(initialStopEnd);
  });

  it('switches gradient kinds cleanly across linear, radial, and conic', () => {
    const state = useGradientState();

    state.setKind('radial');
    expect(state.gradient.value.kind).toBe('radial');
    expect(state.angleDegrees.value).toBeNull();
    expect(state.functionName.value).toBe('radial-gradient');
    expect(state.serializedCss.value).toMatch(/^radial-gradient\(/);

    state.setKind('conic');
    expect(state.gradient.value.kind).toBe('conic');
    expect(state.angleDegrees.value).toBe(0);
    expect(state.functionName.value).toBe('conic-gradient');
    state.setAngleDegrees(45, { commit: true });
    expect(state.serializedCss.value).toMatch(/^conic-gradient\(from 45deg,/);

    state.setRepeating(true);
    expect(state.functionName.value).toBe('repeating-conic-gradient');
    expect(state.serializedCss.value).toMatch(/^repeating-conic-gradient\(/);

    state.setKind('linear');
    expect(state.gradient.value.kind).toBe('linear');
    expect(state.functionName.value).toBe('repeating-linear-gradient');
  });
});
