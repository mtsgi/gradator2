import {
  angle,
  circleRadialRadiusSize,
  createColorHint,
  createColorStop,
  createConicGradient,
  createLinearGradient,
  createRadialGradient,
  ellipseRadialRadiiSize,
  gradientPosition,
  horizontalEdgeOffset,
  hsl,
  length,
  linearAngleDirection,
  percentage,
  positionValue,
  radialExtentSize,
  srgb,
  verticalKeyword,
} from '@gradator/core';
import { effectScope } from 'vue';
import { describe, expect, it } from 'vitest';
import { withColorAlpha } from '../lib/color-adapter.ts';
import { isConicPositionInRange, TWO_PI } from '../lib/conic-geometry.ts';
import {
  createDefaultPocGradient,
  isSameGradient,
  useGradientState,
  type GradientCommitEvent,
} from './useGradientState.ts';

describe('useGradientState', () => {
  it('initializes with a valid default 2-stop srgb linear gradient and keeps PoC default helper', () => {
    const state = useGradientState();

    expect(state.gradient.value.kind).toBe('linear');
    expect(state.gradient.value.repeating).toBe(false);
    expect(state.colorStops.value).toHaveLength(2);
    expect(state.colorStops.value[0].id).toBe('stop-1');
    expect(state.colorStops.value[1].id).toBe('stop-2');
    expect(state.colorStops.value[0].color.space).toBe('srgb');
    expect(state.colorStops.value[1].color.space).toBe('srgb');
    expect(state.canRemoveStop.value).toBe(false);
    expect(state.validation.value.valid).toBe(true);
    expect(state.validation.value.warnings).toEqual([]);
    expect(state.functionName.value).toBe('linear-gradient');
    expect(state.serializedCss.value).toBe(
      'linear-gradient(135deg, rgb(56 189 248) 0%, rgb(139 92 246) 100%)',
    );
    expect(state.horizontalTrackCss.value).toBe(
      'linear-gradient(90deg, rgb(56 189 248) 0%, rgb(139 92 246) 100%)',
    );
    expect(state.declaration.value.ok).toBe(true);

    const pocState = useGradientState({ initialGradient: createDefaultPocGradient() });
    expect(pocState.colorStops.value[0].color.space).toBe('srgb');
    expect(pocState.colorStops.value[1].color.space).toBe('hsl');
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
      initialGradient: createDefaultPocGradient(),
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
      initialGradient: createDefaultPocGradient(),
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
      initialGradient: createDefaultPocGradient(),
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
    expect(state.serializedCss.value).toMatch(/^conic-gradient\(from 45deg at 50% 50%,/);

    state.setRepeating(true);
    expect(state.functionName.value).toBe('repeating-conic-gradient');
    expect(state.serializedCss.value).toMatch(/^repeating-conic-gradient\(/);

    state.setKind('linear');
    expect(state.gradient.value.kind).toBe('linear');
    expect(state.functionName.value).toBe('repeating-linear-gradient');
  });

  it('atomically updates stop position and array order on crossing, and restores both on cancel', () => {
    const commits: GradientCommitEvent[] = [];
    const state = useGradientState({ onCommit: (e) => commits.push(e) });

    // Add a middle stop at 50% -> [stop-1@0%, stop-3@50%, stop-2@100%]
    const added = state.addColorStopAt(50);
    expect(added.ok).toBe(true);
    expect(state.colorStops.value.map((s) => s.id)).toEqual(['stop-1', 'stop-3', 'stop-2']);
    expect(state.selectedStopId.value).toBe('stop-3');
    expect(commits).toHaveLength(1);

    // Live drag stop-1 past stop-3 to 75% -> order becomes [stop-3@50%, stop-1@75%, stop-2@100%]
    const live = state.setStopPositionAndOrder('stop-1', 75, { commit: false });
    if (!live.ok || live.transactionId === undefined) {
      throw new Error('Expected live transaction id');
    }
    expect(state.colorStops.value.map((s) => s.id)).toEqual(['stop-3', 'stop-1', 'stop-2']);
    expect(state.colorStops.value[1].position).toEqual(percentage(75));

    // Cancel restores BOTH position (0%) AND original array order ([stop-1, stop-3, stop-2])
    expect(
      state.cancelPending({
        operationKey: 'stop-position:stop-1',
        transactionId: live.transactionId,
      }),
    ).toBe(true);
    expect(state.colorStops.value.map((s) => s.id)).toEqual(['stop-1', 'stop-3', 'stop-2']);
    expect(state.colorStops.value[0].position).toEqual(percentage(0));
    expect(commits).toHaveLength(1);

    // Crossing and committing updates order in a single commit
    const live2 = state.setStopPositionAndOrder('stop-1', 75, { commit: false });
    if (!live2.ok || live2.transactionId === undefined) {
      throw new Error('Expected live2 transaction id');
    }
    expect(
      state.commitPending({
        operationKey: 'stop-position:stop-1',
        transactionId: live2.transactionId,
      }),
    ).toBe(true);
    expect(state.colorStops.value.map((s) => s.id)).toEqual(['stop-3', 'stop-1', 'stop-2']);
    expect(commits).toHaveLength(2);
  });

  it('supports adding near selected, duplicating hard stops, reordering same-position stops, and enforces minimum 2 stops', () => {
    const state = useGradientState();

    // Cannot remove when only 2 stops exist
    expect(state.canRemoveStop.value).toBe(false);
    state.removeColorStop('stop-1');
    expect(state.colorStops.value).toHaveLength(2);
    expect(state.commitCount.value).toBe(0);

    // Add near selected (stop-1@0% -> midpoint 50%, copying stop-1 color)
    const nearRes = state.addColorStopNearSelected();
    expect(nearRes.ok).toBe(true);
    expect(state.colorStops.value).toHaveLength(3);
    expect(state.canRemoveStop.value).toBe(true);
    const addedStop = state.colorStops.value[1];
    expect(addedStop.position).toEqual(percentage(50));
    expect(addedStop.color).toEqual(state.colorStops.value[0].color);
    expect(state.selectedStopId.value).toBe(addedStop.id);

    // Duplicate creates hard stop at exact same position & selects duplicate
    const dupRes = state.duplicateColorStop(addedStop.id);
    expect(dupRes.ok).toBe(true);
    expect(state.colorStops.value).toHaveLength(4);
    const dupStop = state.colorStops.value[2];
    expect(dupStop.position).toEqual(percentage(50));
    expect(state.selectedStopId.value).toBe(dupStop.id);

    // Reorder same-position hard stops works cleanly
    state.reorderStop(dupStop.id, 'prev');
    expect(state.colorStops.value[1].id).toBe(dupStop.id);
    expect(state.colorStops.value[2].id).toBe(addedStop.id);

    // Reordering non-equal neighbor is a safe no-op
    const beforeNoop = state.gradient.value;
    state.reorderStop('stop-1', 'next');
    expect(state.gradient.value).toBe(beforeNoop);

    // Remove selected middle stop selects next stop
    state.selectStop(dupStop.id);
    state.removeColorStop(dupStop.id);
    expect(state.selectedStopId.value).toBe(addedStop.id);

    // Remove remaining middle stop selects stop-2, leaving 2 stops
    state.removeColorStop(addedStop.id);
    expect(state.colorStops.value).toHaveLength(2);
    expect(state.selectedStopId.value).toBe('stop-2');
    expect(state.canRemoveStop.value).toBe(false);
  });

  it('tracks repeating period info and generates horizontal repeating track CSS without mutating stop positions', () => {
    const state = useGradientState();
    state.setStopPositionAndOrder('stop-2', 35, { commit: true });
    state.setRepeating(true);

    expect(state.repeatingPeriod.value).toEqual({
      startPercent: 0,
      endPercent: 35,
      spanPercent: 35,
      isDegenerate: false,
    });
    expect(state.horizontalTrackCss.value).toBe(
      'repeating-linear-gradient(90deg, rgb(56 189 248) 0%, rgb(139 92 246) 35%)',
    );
    expect(state.serializedCss.value).toBe(
      'repeating-linear-gradient(135deg, rgb(56 189 248) 0%, rgb(139 92 246) 35%)',
    );

    // Degenerate repeating interval surfaces validation warning while still serializing CSS
    state.setStopPositionAndOrder('stop-2', 0, { commit: true });
    expect(state.repeatingPeriod.value?.isDegenerate).toBe(true);
    expect(
      state.validation.value.warnings.some((w) => w.code === 'DEGENERATE_REPEATING_INTERVAL'),
    ).toBe(true);
    expect(state.serializedCss.value).not.toBeNull();
  });

  it('flushes and isolates transactions when distinct gestureIds share the same operationKey', () => {
    const commits: GradientCommitEvent[] = [];
    const state = useGradientState({ onCommit: (e) => commits.push(e) });

    const tx1 = state.setAngleDegrees(90, {
      commit: false,
      operationKey: 'set-angle',
      gestureId: 1,
    });
    if (!tx1.ok || tx1.transactionId === undefined) {
      throw new Error('Expected tx1 id');
    }

    const tx2 = state.setAngleDegrees(200, {
      commit: false,
      operationKey: 'set-angle',
      gestureId: 2,
    });
    if (!tx2.ok || tx2.transactionId === undefined) {
      throw new Error('Expected tx2 id');
    }

    expect(tx2.transactionId).not.toBe(tx1.transactionId);
    expect(commits).toHaveLength(1);
    expect(state.angleDegrees.value).toBe(200);

    // Stale cancel referencing gesture 1 must be ignored
    expect(
      state.cancelPending({
        operationKey: 'set-angle',
        transactionId: tx1.transactionId,
        gestureId: 1,
      }),
    ).toBe(false);
    expect(state.angleDegrees.value).toBe(200);

    // Canceling gesture 2 reverts to gesture 1's committed 90deg, not initial 135deg
    expect(
      state.cancelPending({
        operationKey: 'set-angle',
        transactionId: tx2.transactionId,
        gestureId: 2,
      }),
    ).toBe(true);
    expect(state.angleDegrees.value).toBe(90);
    expect(commits).toHaveLength(1);
  });

  it('switches Linear <-> Radial preserving shared stops/repeating/selection and per-kind session geometry', () => {
    const state = useGradientState();

    // Customize Linear angle, stops, repeating, and selection
    state.setAngleDegrees(45, { commit: true });
    state.setRepeating(true);
    state.addColorStopAt(50);
    const addedStopId = state.selectedStopId.value;
    expect(addedStopId).toBe('stop-3');

    // First switch to Radial -> explicit ellipse farthest-corner at 50% 50%
    const toRadial = state.setKind('radial');
    expect(toRadial.ok).toBe(true);
    expect(state.gradient.value.kind).toBe('radial');
    expect(state.gradient.value.repeating).toBe(true);
    expect(state.selectedStopId.value).toBe(addedStopId);
    expect(state.colorStops.value.map((s) => s.id)).toEqual(['stop-1', 'stop-3', 'stop-2']);
    expect(state.serializedCss.value).toBe(
      'repeating-radial-gradient(ellipse farthest-corner at 50% 50%, rgb(56 189 248) 0%, rgb(56 189 248) 50%, rgb(139 92 246) 100%)',
    );
    expect(state.horizontalTrackCss.value).toBe(
      'repeating-linear-gradient(90deg, rgb(56 189 248) 0%, rgb(56 189 248) 50%, rgb(139 92 246) 100%)',
    );

    // Edit Radial geometry (circle + closest-side + center 25% 75%)
    state.setRadialShape('circle', { width: 200, height: 200 });
    state.setRadialExtent('closest-side');
    state.setRadialPosition(
      gradientPosition(positionValue(percentage(25)), positionValue(percentage(75))),
      { commit: true },
    );
    expect(state.serializedCss.value).toContain('circle closest-side at 25% 75%');

    // Switch back to Linear -> restores 45deg while keeping shared stops/repeating
    state.setKind('linear');
    expect(state.gradient.value.kind).toBe('linear');
    expect(state.angleDegrees.value).toBe(45);
    expect(state.gradient.value.repeating).toBe(true);
    expect(state.colorStops.value.map((s) => s.id)).toEqual(['stop-1', 'stop-3', 'stop-2']);

    // Mutate stops while in Linear, then return to Radial -> restores circle closest-side at 25% 75% with NEW stops!
    state.setStopPositionAndOrder('stop-3', 30, { commit: true });
    state.setKind('radial');
    expect(state.serializedCss.value).toBe(
      'repeating-radial-gradient(circle closest-side at 25% 75%, rgb(56 189 248) 0%, rgb(56 189 248) 30%, rgb(139 92 246) 100%)',
    );
  });

  it('supports atomic Extent -> Custom live drag, cancel rollback to Extent, 2-axis center cancel, and Circle <-> Ellipse custom conversion', () => {
    const commits: GradientCommitEvent[] = [];
    const state = useGradientState({ onCommit: (e) => commits.push(e) });
    state.setKind('radial');
    const beforeDragCommits = commits.length;

    // 1. Live drag from Extent -> Custom then cancel reverts cleanly back to farthest-corner
    const liveRes = state.setRadialSize(ellipseRadialRadiiSize(percentage(60), percentage(70.71)), {
      commit: false,
      operationKey: 'radial-radius-x',
      gestureId: 10,
    });
    expect(liveRes.ok).toBe(true);
    expect(state.serializedCss.value).toContain('ellipse 60% 70.71% at 50% 50%');

    expect(
      state.cancelPending({
        operationKey: 'radial-radius-x',
        gestureId: 10,
      }),
    ).toBe(true);
    expect(state.serializedCss.value).toContain('ellipse farthest-corner at 50% 50%');
    expect(commits).toHaveLength(beforeDragCommits);

    // 2. Live 2-axis Center drag + cancel reverts both axes atomically
    state.setRadialPosition(
      gradientPosition(positionValue(percentage(20)), positionValue(percentage(80))),
      { commit: false, operationKey: 'radial-center', gestureId: 11 },
    );
    expect(state.serializedCss.value).toContain('at 20% 80%');
    state.cancelPending({ operationKey: 'radial-center', gestureId: 11 });
    expect(state.serializedCss.value).toContain('at 50% 50%');

    // 3. Switch to Custom via Inspector (200x100 preview): farthest-corner => rx = 100*sqrt2 (70.71%), ry = 50*sqrt2 (70.71%)
    state.setRadialCustomMode({ width: 200, height: 100 });
    expect(state.serializedCss.value).toContain('ellipse 70.71% 70.71% at 50% 50%');

    // 4. Ellipse Custom (50% of 200 = 100px, 50% of 100 = 50px) -> Circle: arithmetic mean 75px
    state.setRadialSize(ellipseRadialRadiiSize(percentage(50), percentage(50)), { commit: true });
    const exactCircleRes = state.setRadialShape('circle', { width: 200, height: 100 });
    expect(exactCircleRes.ok).toBe(true);
    expect(exactCircleRes.conversionKind).toBe('exact');
    expect(state.serializedCss.value).toContain('circle 75px at 50% 50%');

    // 5. Circle Custom (75px) -> Ellipse: duplicates 75px to both axes
    const toEllipseRes = state.setRadialShape('ellipse', { width: 200, height: 100 });
    expect(toEllipseRes.ok).toBe(true);
    expect(toEllipseRes.conversionKind).toBe('exact');
    expect(state.serializedCss.value).toContain('ellipse 75px 75px at 50% 50%');

    // 6. Same relative unit Ellipse (10rem 20rem) -> Circle preserves unit without fallback prompt
    state.setRadialSize(ellipseRadialRadiiSize(length(10, 'rem'), length(20, 'rem')), {
      commit: true,
    });
    const preservedCircleRes = state.setRadialShape('circle', { width: 200, height: 100 });
    expect(preservedCircleRes.ok).toBe(true);
    expect(preservedCircleRes.conversionKind).toBe('preserved-unit');
    expect(state.serializedCss.value).toContain('circle 15rem at 50% 50%');
    state.setRadialShape('ellipse', { width: 200, height: 100 });

    // 7. Mixed relative unit Ellipse (10rem 50%) -> Circle must NOT silently replace with farthest-corner
    state.setRadialSize(ellipseRadialRadiiSize(length(10, 'rem'), percentage(50)), {
      commit: true,
    });
    const commitsBeforeFallback = state.commitCount.value;
    const blockedSwitch = state.setRadialShape('circle', { width: 200, height: 100 });
    expect(blockedSwitch.ok).toBe(false);
    if (blockedSwitch.ok) {
      throw new Error('Expected mixed relative unit switch to require explicit confirmation');
    }
    expect(blockedSwitch.conversionKind).toBe('fallback-extent');
    expect(blockedSwitch.fallbackReplacementSize).toEqual(radialExtentSize('farthest-corner'));
    expect(state.serializedCss.value).toContain('ellipse 10rem 50% at 50% 50%');
    expect(state.commitCount.value).toBe(commitsBeforeFallback);
    expect(state.lastOperationError.value).toBeNull();

    // Explicit confirmation applies circle farthest-corner and surfaces conversionKind: 'fallback-extent'
    const confirmedSwitch = state.setRadialShape(
      'circle',
      { width: 200, height: 100 },
      { allowFallbackReplace: true },
    );
    expect(confirmedSwitch.ok).toBe(true);
    expect(confirmedSwitch.conversionKind).toBe('fallback-extent');
    expect(state.serializedCss.value).toContain('circle farthest-corner at 50% 50%');
    expect(state.commitCount.value).toBe(commitsBeforeFallback + 1);
  });

  it('requires explicit confirmation for Extent -> Custom when effective radii cannot be resolved and rejects non-finite radial mutations', () => {
    const radialRelCenter = createRadialGradient({
      id: 'radial-rel-center',
      shape: 'ellipse',
      size: radialExtentSize('farthest-corner'),
      position: gradientPosition(positionValue(length(10, 'rem')), positionValue(percentage(50))),
      stops: [
        createColorStop({
          id: 's1',
          color: srgb(56, 189, 248, 1),
          position: percentage(0),
        }),
        createColorStop({
          id: 's2',
          color: srgb(139, 92, 246, 1),
          position: percentage(100),
        }),
      ],
    });
    const state = useGradientState({ initialGradient: radialRelCenter });

    // Extent -> Custom with unresolvable relative center MUST NOT silently replace Extent
    const blockedCustom = state.setRadialCustomMode({ width: 200, height: 100 });
    expect(blockedCustom.ok).toBe(false);
    if (blockedCustom.ok) {
      throw new Error('Expected Extent -> Custom to require explicit confirmation');
    }
    expect(blockedCustom.conversionKind).toBe('fallback-replace');
    expect(blockedCustom.fallbackReason).toBe('unsupported-unit');
    expect(blockedCustom.fallbackUnsupportedUnits).toEqual(['rem']);
    expect(blockedCustom.fallbackReplacementSize).toEqual(
      ellipseRadialRadiiSize(percentage(50), percentage(50)),
    );
    expect(state.serializedCss.value).toContain('ellipse farthest-corner at 10rem 50%');
    expect(state.commitCount.value).toBe(0);
    expect(state.lastOperationError.value).toBeNull();

    // Explicit replacement applies 50% 50% while preserving untouched `at 10rem 50%`
    const confirmedCustom = state.setRadialCustomMode(
      { width: 200, height: 100 },
      { allowFallbackReplace: true },
    );
    expect(confirmedCustom.ok).toBe(true);
    expect(confirmedCustom.conversionKind).toBe('fallback-replace');
    expect(state.serializedCss.value).toContain('ellipse 50% 50% at 10rem 50%');
    expect(state.commitCount.value).toBe(1);

    // Circle Extent with unresolvable center also requires explicit confirmation and suggests px replacement
    state.setRadialShape('circle', { width: 200, height: 100 });
    state.setRadialExtent('closest-side');
    const blockedCircleCustom = state.setRadialCustomMode({ width: 200, height: 100 });
    expect(blockedCircleCustom.ok).toBe(false);
    if (blockedCircleCustom.ok) {
      throw new Error('Expected circle Extent -> Custom to require confirmation');
    }
    expect(blockedCircleCustom.conversionKind).toBe('fallback-replace');
    expect(blockedCircleCustom.fallbackReplacementSize).toEqual(
      circleRadialRadiusSize(length(50, 'px')),
    );

    const confirmedCircleCustom = state.setRadialCustomMode(
      { width: 200, height: 100 },
      { allowFallbackReplace: true },
    );
    expect(confirmedCircleCustom.ok).toBe(true);
    expect(confirmedCircleCustom.conversionKind).toBe('fallback-replace');
    expect(state.serializedCss.value).toContain('circle 50px at 10rem 50%');

    // Overflowed Ellipse -> Circle also requires explicit confirmation instead of producing Infinitypx
    state.setRadialShape('ellipse', { width: 200, height: 100 });
    state.setRadialSize(ellipseRadialRadiiSize(percentage(1e308), percentage(50)), {
      commit: true,
    });
    const blockedOverflowShape = state.setRadialShape('circle', { width: 200, height: 100 });
    expect(blockedOverflowShape.ok).toBe(false);
    if (blockedOverflowShape.ok) {
      throw new Error('Expected overflowed Ellipse -> Circle to require confirmation');
    }
    expect(blockedOverflowShape.conversionKind).toBe('fallback-extent');
    const afterBlockedOverflow = state.gradient.value;
    if (afterBlockedOverflow.kind !== 'radial') {
      throw new Error('Expected radial gradient');
    }
    expect(afterBlockedOverflow.shape).toBe('ellipse');
    expect(afterBlockedOverflow.size).toEqual(
      ellipseRadialRadiiSize(percentage(1e308), percentage(50)),
    );

    // Non-finite inputs to setRadialSize / setRadialPosition / setRadialPositionAxisPercent are rejected safely
    const beforeInvalid = state.gradient.value;
    const commitsBeforeInvalid = state.commitCount.value;

    const infSize = state.setRadialSize(
      ellipseRadialRadiiSize(percentage(Number.POSITIVE_INFINITY), percentage(50)),
      { commit: true },
    );
    expect(infSize.ok).toBe(false);
    expect(state.gradient.value).toBe(beforeInvalid);
    expect(state.commitCount.value).toBe(commitsBeforeInvalid);
    expect(state.lastOperationError.value?.code).toBe('INVALID_GEOMETRY');

    const nanPosAxis = state.setRadialPositionAxisPercent('x', Number.NaN, { commit: true });
    expect(nanPosAxis.ok).toBe(false);
    expect(state.gradient.value).toBe(beforeInvalid);

    const infPos = state.setRadialPosition(
      gradientPosition(
        positionValue(percentage(Number.POSITIVE_INFINITY)),
        positionValue(percentage(50)),
      ),
      { commit: true },
    );
    expect(infPos.ok).toBe(false);
    expect(state.gradient.value).toBe(beforeInvalid);
  });

  it('preserves untouched non-% position axes and suppresses horizontalTrackCss for Radial gradients containing Length stops', () => {
    const radialWithSpecials = createRadialGradient({
      id: 'radial-special',
      shape: 'circle',
      size: circleRadialRadiusSize(length(80, 'px')),
      position: gradientPosition(
        horizontalEdgeOffset('right', length(20, 'px')),
        verticalKeyword('bottom'),
      ),
      stops: [
        createColorStop({
          id: 's1',
          color: srgb(56, 189, 248, 1),
          position: percentage(0),
        }),
        createColorStop({
          id: 's2',
          color: srgb(139, 92, 246, 1),
          position: length(60, 'px'),
        }),
      ],
    });
    const state = useGradientState({ initialGradient: radialWithSpecials });

    // Non-% stop must NOT synthesize misleading horizontal track CSS or mutate unit
    expect(state.hasNonPercentStop.value).toBe(true);
    expect(state.horizontalTrackCss.value).toBeNull();
    expect(state.serializedCss.value).toContain('60px');

    // Editing only Y axis preserves untouched X axis (`right 20px`) verbatim
    state.setRadialPositionAxisPercent('y', 30, { commit: true });
    expect(state.serializedCss.value).toContain('at right 20px top 30%');
  });

  it('keeps Linear, Radial, and Conic geometries strictly independent while initializing Conic at from 0deg at 50% 50%', () => {
    const state = useGradientState();
    state.selectStop('stop-2');
    state.setRepeating(true);
    state.setAngleDegrees(225, { commit: true });

    // Switch Linear -> Radial and customize Radial position & shape
    expect(state.setKind('radial').ok).toBe(true);
    state.setRadialShape('circle', { width: 200, height: 200 });
    state.setRadialPositionAxisPercent('x', 20, { commit: true });
    state.setRadialPositionAxisPercent('y', 80, { commit: true });
    expect(state.serializedCss.value).toContain(
      'repeating-radial-gradient(circle farthest-corner at 20% 80%',
    );

    // First switch to Conic MUST start explicitly at `from 0deg at 50% 50%` (never inheriting Radial's 20% 80%)
    expect(state.setKind('conic').ok).toBe(true);
    expect(state.gradient.value.kind).toBe('conic');
    expect(state.gradient.value.repeating).toBe(true);
    expect(state.selectedStopId.value).toBe('stop-2');
    expect(state.serializedCss.value).toBe(
      'repeating-conic-gradient(from 0deg at 50% 50%, rgb(56 189 248) 0%, rgb(139 92 246) 100%)',
    );

    // Customize Conic angle (in turn) and center position
    state.setConicAngle(angle(0.25, 'turn'), { commit: true });
    state.setConicPositionAxisPercent('x', 70, { commit: true });
    state.setConicPositionAxisPercent('y', 30, { commit: true });
    expect(state.serializedCss.value).toContain('from 0.25turn at 70% 30%');

    // Switch back to Radial -> Radial restores `circle ... at 20% 80%`, unaffected by Conic
    expect(state.setKind('radial').ok).toBe(true);
    expect(state.serializedCss.value).toContain(
      'repeating-radial-gradient(circle farthest-corner at 20% 80%',
    );

    // Switch back to Linear -> Linear restores `225deg`
    expect(state.setKind('linear').ok).toBe(true);
    expect(state.serializedCss.value).toContain('repeating-linear-gradient(225deg,');

    // Switch back to Conic -> Conic restores `from 0.25turn at 70% 30%`
    expect(state.setKind('conic').ok).toBe(true);
    expect(state.serializedCss.value).toContain(
      'repeating-conic-gradient(from 0.25turn at 70% 30%',
    );
    expect(state.selectedStopId.value).toBe('stop-2');
  });

  it('requires explicit confirmation for incompatible kind switches, flushes live edits first, and rejects stale snapshots', () => {
    const commits: GradientCommitEvent[] = [];
    const conicWithAngles = createConicGradient({
      id: 'conic-angles',
      angle: angle(45, 'deg'),
      position: gradientPosition(positionValue(percentage(60)), positionValue(percentage(40))),
      stops: [
        createColorStop({ id: 'c1', color: srgb(255, 0, 0, 1), position: angle(90, 'deg') }),
        createColorHint({ id: 'h1', position: angle(0.5, 'turn') }),
        createColorStop({ id: 'c2', color: srgb(0, 0, 255, 1), position: angle(400, 'grad') }),
      ],
    });
    const state = useGradientState({
      initialGradient: conicWithAngles,
      onCommit: (event) => commits.push(event),
    });
    state.selectStop('c2');

    // Open a pending live edit BEFORE requesting kind switch -> setKind MUST flush it first
    const liveRes = state.setConicAngle(angle(60, 'deg'), { commit: false });
    expect(liveRes.ok).toBe(true);
    expect(state.hasPendingCommit.value).toBe(true);

    const beforeSwitch = state.gradient.value;
    const blocked = state.setKind('linear');
    expect(blocked.ok).toBe(false);
    expect(state.hasPendingCommit.value).toBe(false); // Live edit was flushed before inspection
    expect(commits).toHaveLength(1); // Only the flushed conic angle edit committed
    expect(state.lastOperationError.value).toBeNull();
    expect(state.gradient.value.kind).toBe('conic');
    expect(state.selectedStopId.value).toBe('c2');
    if (blocked.ok || blocked.kindSwitchPrompt === undefined) {
      throw new Error('Expected kindSwitchPrompt');
    }
    expect(blocked.kindSwitchPrompt.expectedGradient).toBe(beforeSwitch);
    expect(blocked.kindSwitchPrompt.recommendedStrategy).toBe('convert-angle');
    expect(blocked.kindSwitchPrompt.items).toHaveLength(3);

    // Mutate the model AFTER the confirmation prompt was generated -> stale snapshot MUST be rejected!
    state.setStopPositionValueAndOrder('c1', angle(180, 'deg'), { commit: true });
    const commitsBeforeStaleConfirm = state.commitCount.value;
    const staleConfirm = state.setKind('linear', {
      incompatibleStopPosition: 'convert-angle',
      expectedGradient: blocked.kindSwitchPrompt.expectedGradient,
    });
    expect(staleConfirm.ok).toBe(false);
    if (staleConfirm.ok) {
      throw new Error('Expected stale snapshot to be rejected');
    }
    expect(staleConfirm.kindSwitchStale).toBe(true);
    expect(staleConfirm.kindSwitchPrompt).toBeDefined();
    expect(staleConfirm.kindSwitchPrompt?.items[0].beforeText).toBe('180deg');
    expect(staleConfirm.kindSwitchPrompt?.items[0].afterText).toBe('50%');
    // Unapproved conversion must NOT have executed
    expect(state.gradient.value.kind).toBe('conic');
    expect(state.commitCount.value).toBe(commitsBeforeStaleConfirm);

    // Approving with the fresh expectedGradient snapshot succeeds atomically
    const confirmed = state.setKind('linear', {
      incompatibleStopPosition: 'convert-angle',
      expectedGradient: staleConfirm.kindSwitchPrompt!.expectedGradient,
    });
    expect(confirmed.ok).toBe(true);
    expect(state.gradient.value.kind).toBe('linear');
    expect(state.selectedStopId.value).toBe('c2');
    expect(state.serializedCss.value).toContain('rgb(255 0 0) 50%, 50%, rgb(0 0 255) 100%');
    expect(state.commitCount.value).toBe(commitsBeforeStaleConfirm + 1);
  });

  it('requires confirmation when switching Linear/Radial with Length stops/hints to Conic and preserves state on cancel', () => {
    const radialPx = createRadialGradient({
      id: 'rad-px',
      shape: 'circle',
      size: circleRadialRadiusSize(length(80, 'px')),
      position: gradientPosition(positionValue(percentage(35)), positionValue(percentage(65))),
      stops: [
        createColorStop({ id: 'r1', color: srgb(255, 0, 0, 1), position: length(10, 'px') }),
        createColorHint({ id: 'rh1', position: length(40, 'px') }),
        createColorStop({ id: 'r2', color: srgb(0, 0, 255, 1), position: percentage(100) }),
      ],
    });
    const state = useGradientState({ initialGradient: radialPx });
    const initialSnapshot = state.gradient.value;

    const blocked = state.setKind('conic');
    expect(blocked.ok).toBe(false);
    expect(state.gradient.value).toBe(initialSnapshot);
    expect(state.commitCount.value).toBe(0);
    if (blocked.ok || blocked.kindSwitchPrompt === undefined) {
      throw new Error('Expected drop confirmation prompt');
    }
    expect(blocked.kindSwitchPrompt.recommendedStrategy).toBe('drop');
    expect(blocked.kindSwitchPrompt.items.map((item) => [item.stopId, item.action])).toEqual([
      ['r1', 'omit-position'],
      ['rh1', 'remove-hint'],
    ]);

    const confirmed = state.setKind('conic', {
      incompatibleStopPosition: 'drop',
      expectedGradient: blocked.kindSwitchPrompt.expectedGradient,
    });
    expect(confirmed.ok).toBe(true);
    expect(state.gradient.value.kind).toBe('conic');
    expect(state.hasOmittedStopPosition.value).toBe(true);
    expect(state.serializedCss.value).toBe(
      'conic-gradient(from 0deg at 50% 50%, rgb(255 0 0), rgb(0 0 255) 100%)',
    );
  });

  it('preserves Conic stop units (including exact 2π rad), handles crossing cancel rollback, out-of-range stops, and temporary horizontalTrackCss', () => {
    const state = useGradientState();
    expect(state.setKind('conic').ok).toBe(true);

    // Convert stop-2 (100%) explicitly to rad -> MUST keep exact 2*Math.PI rad and remain in-range
    expect(state.setStopUnit('stop-2', 'rad').ok).toBe(true);
    const stop2 = state.colorStops.value.find((s) => s.id === 'stop-2');
    expect(stop2?.position).toEqual(angle(TWO_PI, 'rad'));
    expect(isConicPositionInRange(stop2!.position as ReturnType<typeof angle>)).toBe(true);
    expect(state.hasOutOfRangeConicStop.value).toBe(false);
    expect(state.serializedCss.value).toContain(`${TWO_PI}rad`);

    // Convert stop-1 (0%) to deg, drag live past stop-2 (360deg) -> reorder, then cancel -> restores both position & order!
    expect(state.setStopUnit('stop-1', 'deg').ok).toBe(true);
    state.setStopPositionValueAndOrder('stop-1', angle(180, 'deg'), { commit: true });
    state.setStopPositionValueAndOrder('stop-2', angle(Math.PI / 2, 'rad'), { commit: true });
    // Now stop-2 (90deg) is before stop-1 (180deg)
    expect(state.colorStops.value.map((s) => s.id)).toEqual(['stop-2', 'stop-1']);

    const beforeLiveCross = state.gradient.value;
    const liveCross = state.setStopPositionValueAndOrder('stop-2', angle(1.5 * Math.PI, 'rad'), {
      commit: false,
      operationKey: 'stop-position:stop-2',
    });
    expect(liveCross.ok).toBe(true);
    expect(state.colorStops.value.map((s) => s.id)).toEqual(['stop-1', 'stop-2']);
    expect(state.cancelPending('stop-position:stop-2')).toBe(true);
    expect(state.gradient.value).toBe(beforeLiveCross);
    expect(state.colorStops.value.map((s) => s.id)).toEqual(['stop-2', 'stop-1']);

    // Out-of-range stop position (-30deg) is allowed in model and reflected in CSS & hasOutOfRangeConicStop
    expect(
      state.setStopPositionValueAndOrder('stop-1', angle(-30, 'deg'), { commit: true }).ok,
    ).toBe(true);
    expect(state.hasOutOfRangeConicStop.value).toBe(true);
    expect(state.serializedCss.value).toContain('-30deg');

    // horizontalTrackCss uses a temporary linear model with % stops without mutating the Conic model!
    expect(state.horizontalTrackCss.value).not.toBeNull();
    expect(state.horizontalTrackCss.value).toContain('linear-gradient(90deg,');
    expect(state.horizontalTrackCss.value).not.toContain('-30deg');
    expect(state.horizontalTrackCss.value).not.toMatch(/\drad\b/);
    expect(state.horizontalTrackCss.value).toContain('25%');
    expect(state.serializedCss.value).toContain('conic-gradient(');
    expect(state.serializedCss.value).toContain('-30deg');

    // Conic center untouched non-% axis preservation & non-finite rejection
    const conicSpecial = createConicGradient({
      id: 'conic-special',
      angle: angle(0.25, 'turn'),
      position: gradientPosition(
        horizontalEdgeOffset('right', length(16, 'px')),
        verticalKeyword('bottom'),
      ),
      stops: [
        createColorStop({ id: 's1', color: srgb(255, 0, 0, 1), position: angle(0, 'turn') }),
        createColorStop({ id: 's2', color: srgb(0, 0, 255, 1), position: angle(1e308, 'turn') }),
      ],
    });
    const specialState = useGradientState({ initialGradient: conicSpecial });
    // Overflow turn stop triggers track fallback without breaking conic CSS output
    expect(specialState.horizontalTrackCss.value).toBeNull();
    expect(specialState.trackFallbackReason.value).not.toBeNull();

    // Editing Y axis preserves untouched `right 16px`
    expect(specialState.setConicPositionAxisPercent('y', 25, { commit: true }).ok).toBe(true);
    expect(specialState.serializedCss.value).toContain('at right 16px top 25%');

    // Non-finite conic angle / position rejected cleanly
    const beforeInvalid = specialState.gradient.value;
    expect(specialState.setConicAngle(angle(Number.NaN, 'deg'), { commit: true }).ok).toBe(false);
    expect(
      specialState.setConicPositionAxisPercent('x', Number.POSITIVE_INFINITY, { commit: true }).ok,
    ).toBe(false);
    expect(specialState.gradient.value).toBe(beforeInvalid);

    // Explicit angle unit conversion (`0.25turn` -> `deg` = `90deg`)
    expect(specialState.setConicAngleUnit('deg').ok).toBe(true);
    expect(specialState.serializedCss.value).toContain('from 90deg');

    // Reset conic position -> `at 50% 50%`
    expect(specialState.resetConicPosition().ok).toBe(true);
    expect(specialState.serializedCss.value).toContain('at 50% 50%');
  });

  it('preserves exact floating-point positions, range classification, repeating arc status, and mixed-unit hard-stop reordering across explicit Conic unit conversions', () => {
    const state = useGradientState();
    expect(state.setKind('conic').ok).toBe(true);
    state.setRepeating(true);

    // 1. Tiny positive (0.001%) & near-100% (99.999%) converted to `turn` stay strictly inside (0, 1) and keep repeating active!
    state.setStopPositionValueAndOrder('stop-1', percentage(0.001), { commit: true });
    state.setStopPositionValueAndOrder('stop-2', percentage(99.999), { commit: true });
    expect(state.setStopUnit('stop-1', 'turn').ok).toBe(true);
    expect(state.setStopUnit('stop-2', 'turn').ok).toBe(true);

    const s1After = state.colorStops.value.find((s) => s.id === 'stop-1')!;
    const s2After = state.colorStops.value.find((s) => s.id === 'stop-2')!;
    expect(s1After.position).toEqual(angle(0.00001, 'turn'));
    expect((s2After.position as ReturnType<typeof angle>).value).toBeCloseTo(0.99999, 15);
    expect((s2After.position as ReturnType<typeof angle>).value).toBeLessThan(1);
    expect(state.hasOutOfRangeConicStop.value).toBe(false);
    expect(state.conicRepeatingPeriod.value?.status).toBe('active');
    expect(state.validation.value.valid).toBe(true);

    // 2. Out-of-range (-0.001% and 100.001%) converted to `turn` MUST remain out-of-range!
    state.setStopPositionValueAndOrder('stop-1', percentage(-0.001), { commit: true });
    state.setStopPositionValueAndOrder('stop-2', percentage(100.001), { commit: true });
    expect(state.hasOutOfRangeConicStop.value).toBe(true);
    expect(state.setStopUnit('stop-1', 'turn').ok).toBe(true);
    expect(state.setStopUnit('stop-2', 'turn').ok).toBe(true);
    const out1 = state.colorStops.value.find((s) => s.id === 'stop-1')!;
    const out2 = state.colorStops.value.find((s) => s.id === 'stop-2')!;
    expect(out1.position).toEqual(angle(-0.00001, 'turn'));
    expect((out2.position as ReturnType<typeof angle>).value).toBeGreaterThan(1);
    expect(state.hasOutOfRangeConicStop.value).toBe(true);
    expect(state.conicRepeatingPeriod.value?.status).toBe('out-of-range');

    // 3. Start angle: 0.001deg / 359.999deg / 360.001deg / -0.001deg converted to `turn` without collapsing
    state.setConicAngle(angle(0.001, 'deg'), { commit: true });
    expect(state.setConicAngleUnit('turn').ok).toBe(true);
    if (state.gradient.value.kind !== 'conic') {
      throw new Error('Expected conic gradient');
    }
    expect(state.gradient.value.angle!.value).toBeCloseTo(0.001 / 360, 15);
    expect(state.gradient.value.angle!.value).toBeGreaterThan(0);

    state.setConicAngle(angle(359.999, 'deg'), { commit: true });
    expect(state.setConicAngleUnit('turn').ok).toBe(true);
    expect(state.gradient.value.angle!.value).toBeCloseTo(359.999 / 360, 15);
    expect(state.gradient.value.angle!.value).toBeLessThan(1);

    // Pre-existing unnormalized start angles (360.001deg and -0.001deg) also convert without rounding or silent wrapping
    const overAngleState = useGradientState({
      initialGradient: createConicGradient({
        id: 'conic-over-angle',
        angle: angle(360.001, 'deg'),
        stops: [
          createColorStop({ id: 'a1', color: srgb(255, 0, 0, 1), position: percentage(0) }),
          createColorStop({ id: 'a2', color: srgb(0, 0, 255, 1), position: percentage(100) }),
        ],
      }),
    });
    expect(overAngleState.setConicAngleUnit('turn').ok).toBe(true);
    if (overAngleState.gradient.value.kind !== 'conic') {
      throw new Error('Expected conic gradient');
    }
    expect(overAngleState.gradient.value.angle!.value).toBeCloseTo(360.001 / 360, 15);
    expect(overAngleState.gradient.value.angle!.value).toBeGreaterThan(1);

    const negAngleState = useGradientState({
      initialGradient: createConicGradient({
        id: 'conic-neg-angle',
        angle: angle(-0.001, 'deg'),
        stops: [
          createColorStop({ id: 'b1', color: srgb(255, 0, 0, 1), position: percentage(0) }),
          createColorStop({ id: 'b2', color: srgb(0, 0, 255, 1), position: percentage(100) }),
        ],
      }),
    });
    expect(negAngleState.setConicAngleUnit('turn').ok).toBe(true);
    if (negAngleState.gradient.value.kind !== 'conic') {
      throw new Error('Expected conic gradient');
    }
    expect(negAngleState.gradient.value.angle!.value).toBeCloseTo(-0.001 / 360, 15);
    expect(negAngleState.gradient.value.angle!.value).toBeLessThan(0);

    // 4. Mixed-unit hard stop (`10deg` duplicated and converted to `turn`): stays reorderable!
    state.setStopPositionValueAndOrder('stop-1', angle(10, 'deg'), { commit: true });
    state.setStopPositionValueAndOrder('stop-2', percentage(100), { commit: true });
    expect(state.duplicateColorStop('stop-1').ok).toBe(true);
    const dupId = state.colorStops.value[1].id;
    expect(state.setStopUnit(dupId, 'turn').ok).toBe(true);
    expect(state.colorStops.value.map((s) => s.id)).toEqual(['stop-1', dupId, 'stop-2']);
    expect(state.reorderStop('stop-1', 'next').ok).toBe(true);
    expect(state.colorStops.value.map((s) => s.id)).toEqual([dupId, 'stop-1', 'stop-2']);
  });

  it('replaceGradient validates before touching pending transactions/selection/caches and resets geometry caches on valid replacement', () => {
    const state = useGradientState();
    state.selectStop('stop-2');

    // Customize radial geometry so it is cached in session memory
    expect(state.setKind('radial').ok).toBe(true);
    state.setRadialShape('circle', { width: 200, height: 200 });
    state.setRadialPositionAxisPercent('x', 20, { commit: true });
    expect(state.setKind('linear').ok).toBe(true);

    // Start a pending live angle edit
    const live = state.setAngleDegrees(60, { commit: false, operationKey: 'set-angle' });
    expect(live.ok).toBe(true);
    expect(state.hasPendingCommit.value).toBe(true);
    const beforeInvalid = state.gradient.value;
    const beforeTx = state.activeTransaction.value;

    // Invalid gradient (only 1 stop) MUST fail WITHOUT clearing pendingTransaction, selection, or caches
    const invalidRes = state.replaceGradient({
      kind: 'linear',
      id: 'broken',
      repeating: false,
      stops: [createColorStop({ id: 'only', color: srgb(0, 0, 0, 1) })],
    });
    expect(invalidRes.ok).toBe(false);
    expect(state.gradient.value).toBe(beforeInvalid);
    expect(state.selectedStopId.value).toBe('stop-2');
    expect(state.hasPendingCommit.value).toBe(true);
    expect(state.activeTransaction.value).toEqual(beforeTx);

    // Valid replacement clears pending transaction, updates selection safely, and resets radial cache
    const replacement = createLinearGradient({
      id: 'loaded-linear',
      repeating: false,
      direction: linearAngleDirection(angle(180, 'deg')),
      stops: [
        createColorStop({ id: 'new-1', color: srgb(10, 20, 30, 1), position: percentage(0) }),
        createColorStop({ id: 'new-2', color: srgb(40, 50, 60, 1), position: percentage(100) }),
      ],
    });
    const okRes = state.replaceGradient(replacement);
    expect(okRes.ok).toBe(true);
    expect(state.hasPendingCommit.value).toBe(false);
    expect(state.selectedStopId.value).toBe('new-1');

    // Switching to radial after replacement uses clean default radial geometry (ellipse 50% 50%), NOT prior preset's circle 20%
    expect(state.setKind('radial').ok).toBe(true);
    expect(state.serializedCss.value).toContain('ellipse farthest-corner at 50% 50%');
  });
});
