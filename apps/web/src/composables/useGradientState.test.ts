import { hsl, srgb } from '@gradator/core';
import { effectScope } from 'vue';
import { describe, expect, it } from 'vitest';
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
    state.setAngleDegrees(150, { commit: false });
    state.setAngleDegrees(180, { commit: false });
    state.setAngleDegrees(210, { commit: false });

    expect(state.hasPendingCommit.value).toBe(true);
    expect(state.angleDegrees.value).toBe(210);
    expect(commits).toHaveLength(0);

    expect(state.commitPending('set-angle')).toBe(true);
    expect(state.hasPendingCommit.value).toBe(false);
    expect(commits).toHaveLength(1);
    expect(commits[0].previous).toBe(startSnapshot);
    expect(commits[0].current).toBe(state.gradient.value);
    expect(state.commitCount.value).toBe(1);

    // Calling commitPending again is a strict no-op
    expect(state.commitPending('set-angle')).toBe(false);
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

  it('restores the starting snapshot without committing on cancelPending', () => {
    const commits: GradientCommitEvent[] = [];
    const state = useGradientState({
      onCommit: (event) => commits.push(event),
    });

    const startSnapshot = state.gradient.value;
    state.setStopColor('stop-start', srgb(255, 0, 0, 1), { commit: false });
    expect(state.hasPendingCommit.value).toBe(true);
    expect(state.serializedCss.value).toContain('rgb(255 0 0)');

    expect(state.cancelPending()).toBe(true);
    expect(state.hasPendingCommit.value).toBe(false);
    expect(state.gradient.value).toBe(startSnapshot);
    expect(commits).toHaveLength(0);
    expect(state.commitCount.value).toBe(0);
    expect(state.cancelPending()).toBe(false);
  });

  it('flushes a pending live transaction before starting a different operation', () => {
    const commits: GradientCommitEvent[] = [];
    const state = useGradientState({
      onCommit: (event) => commits.push(event),
    });

    const initial = state.gradient.value;
    state.setAngleDegrees(90, { commit: false });
    expect(commits).toHaveLength(0);

    // Starting an unrelated discrete operation flushes the pending angle edit first
    state.setRepeating(true);
    expect(commits).toHaveLength(2);
    expect(commits[0].previous).toBe(initial);
    expect(commits[0].reason).toBe('set-angle');
    expect(commits[1].reason).toBe('set-repeating');
    expect(state.gradient.value.repeating).toBe(true);
    expect(state.angleDegrees.value).toBe(90);
    expect(state.hasPendingCommit.value).toBe(false);

    // Starting another live operation with a different key flushes the first live one
    state.setStopPosition('stop-start', 20, { commit: false });
    state.setStopPosition('stop-end', 80, { commit: false });
    expect(commits).toHaveLength(3);
    expect(commits[2].reason).toBe('stop-position:stop-start');
    expect(state.hasPendingCommit.value).toBe(true);

    state.commitPending('stop-position:stop-end');
    expect(commits).toHaveLength(4);
    expect(commits[3].reason).toBe('stop-position:stop-end');
  });

  it('commits pending live edits automatically on scope disposal (unmount)', () => {
    const commits: GradientCommitEvent[] = [];
    const scope = effectScope();

    scope.run(() => {
      const state = useGradientState({
        initialGradient: createDefaultPocGradient(),
        onCommit: (event) => commits.push(event),
      });
      state.setStopColor('stop-end', hsl(120, 60, 45, 1), { commit: false });
      expect(commits).toHaveLength(0);
    });

    scope.stop();
    expect(commits).toHaveLength(1);
    expect(commits[0].reason).toBe('dispose');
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
