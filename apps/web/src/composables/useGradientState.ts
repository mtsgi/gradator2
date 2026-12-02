import {
  angle,
  createColorStop,
  createLinearGradient,
  hsl,
  isColorStop,
  linearAngleDirection,
  percentage,
  setRepeating as setCoreRepeating,
  setGradientKind,
  srgb,
  updateStop,
  validateGradient,
  type Angle,
  type Color,
  type ColorStop,
  type Gradient,
  type GradientKind,
  type GradientOperationError,
  type GradientOperationFailure,
  type GradientOperationResult,
  type GradientOperationSuccess,
  type GradientPosition,
  type GradientStop,
  type HorizontalPosition,
  type Length,
  type LengthPercentage,
  type LinearDirection,
  type RadialSize,
  type StopPosition,
  type VerticalPosition,
} from '@gradator/core';
import { formatGradientFunctionName, serializeDeclaration, serializeGradient } from '@gradator/css';
import { computed, getCurrentScope, onScopeDispose, readonly, ref, shallowRef } from 'vue';
import { isSameColorValue, normalizeHue, normalizeZero } from '../lib/color-adapter.ts';

export interface GradientCommitEvent {
  readonly previous: Gradient;
  readonly current: Gradient;
  readonly reason: string;
}

export interface UseGradientStateOptions {
  readonly initialGradient?: Gradient;
  readonly onCommit?: (event: GradientCommitEvent) => void;
}

export interface PendingTransactionInfo {
  readonly id: number;
  readonly operationKey: string;
}

export interface PendingTransactionMatcher {
  readonly operationKey?: string;
  readonly transactionId?: number;
}

export interface OperationApplyOptions {
  readonly commit?: boolean;
  readonly operationKey?: string;
  readonly transactionId?: number;
  readonly reason?: string;
}

export interface LiveEditOptions {
  readonly commit?: boolean;
  readonly operationKey?: string;
  readonly transactionId?: number;
}

export interface GradientStateOperationSuccess extends GradientOperationSuccess<Gradient> {
  readonly transactionId?: number;
}

export type GradientStateOperationResult = GradientStateOperationSuccess | GradientOperationFailure;

function isSameUnitValue(
  a: Angle | Length | LengthPercentage | StopPosition | undefined,
  b: Angle | Length | LengthPercentage | StopPosition | undefined,
): boolean {
  if (a === b) {
    return true;
  }
  if (a === undefined || b === undefined) {
    return false;
  }
  return a.unit === b.unit && Object.is(a.value, b.value);
}

function isSameLinearDirection(
  a: LinearDirection | undefined,
  b: LinearDirection | undefined,
): boolean {
  if (a === b) {
    return true;
  }
  if (a === undefined || b === undefined || a.kind !== b.kind) {
    return false;
  }
  if (a.kind === 'angle' && b.kind === 'angle') {
    return isSameUnitValue(a.angle, b.angle);
  }
  if (a.kind === 'side-or-corner' && b.kind === 'side-or-corner') {
    return a.to === b.to;
  }
  return false;
}

function isSameHorizontalPosition(a: HorizontalPosition, b: HorizontalPosition): boolean {
  if (a === b) {
    return true;
  }
  if (a.kind !== b.kind) {
    return false;
  }
  if (a.kind === 'value' && b.kind === 'value') {
    return isSameUnitValue(a.value, b.value);
  }
  if (a.kind === 'keyword' && b.kind === 'keyword') {
    return a.keyword === b.keyword;
  }
  if (a.kind === 'edge-offset' && b.kind === 'edge-offset') {
    return a.edge === b.edge && isSameUnitValue(a.offset, b.offset);
  }
  return false;
}

function isSameVerticalPosition(a: VerticalPosition, b: VerticalPosition): boolean {
  if (a === b) {
    return true;
  }
  if (a.kind !== b.kind) {
    return false;
  }
  if (a.kind === 'value' && b.kind === 'value') {
    return isSameUnitValue(a.value, b.value);
  }
  if (a.kind === 'keyword' && b.kind === 'keyword') {
    return a.keyword === b.keyword;
  }
  if (a.kind === 'edge-offset' && b.kind === 'edge-offset') {
    return a.edge === b.edge && isSameUnitValue(a.offset, b.offset);
  }
  return false;
}

function isSameGradientPosition(
  a: GradientPosition | undefined,
  b: GradientPosition | undefined,
): boolean {
  if (a === b) {
    return true;
  }
  if (a === undefined || b === undefined) {
    return false;
  }
  return isSameHorizontalPosition(a.x, b.x) && isSameVerticalPosition(a.y, b.y);
}

function isSameRadialSize(a: RadialSize | undefined, b: RadialSize | undefined): boolean {
  if (a === b) {
    return true;
  }
  if (a === undefined || b === undefined || a.kind !== b.kind) {
    return false;
  }
  if (a.kind === 'extent' && b.kind === 'extent') {
    return a.extent === b.extent;
  }
  if (a.kind === 'length' && b.kind === 'length') {
    return isSameUnitValue(a.radius, b.radius);
  }
  if (a.kind === 'radii' && b.kind === 'radii') {
    return isSameUnitValue(a.x, b.x) && isSameUnitValue(a.y, b.y);
  }
  return false;
}

function isSameStop(a: GradientStop, b: GradientStop): boolean {
  if (a === b) {
    return true;
  }
  if (a.id !== b.id || a.kind !== b.kind) {
    return false;
  }
  if (!isSameUnitValue(a.position, b.position)) {
    return false;
  }
  if (a.kind === 'color' && b.kind === 'color') {
    return isSameColorValue(a.color, b.color);
  }
  return true;
}

/**
 * Structural value equality for two immutable `@gradator/core` Gradients.
 * Used at the live/commit boundary so dragging away and back to the exact
 * starting value is detected as a no-op rather than relying only on `===`.
 */
export function isSameGradient(a: Gradient, b: Gradient): boolean {
  if (a === b) {
    return true;
  }
  if (a.id !== b.id || a.kind !== b.kind || a.repeating !== b.repeating) {
    return false;
  }
  if (a.stops.length !== b.stops.length) {
    return false;
  }

  if (a.kind === 'linear' && b.kind === 'linear') {
    if (!isSameLinearDirection(a.direction, b.direction)) {
      return false;
    }
  } else if (a.kind === 'radial' && b.kind === 'radial') {
    if (
      a.shape !== b.shape ||
      !isSameRadialSize(a.size, b.size) ||
      !isSameGradientPosition(a.position, b.position)
    ) {
      return false;
    }
  } else if (a.kind === 'conic' && b.kind === 'conic') {
    if (!isSameUnitValue(a.angle, b.angle) || !isSameGradientPosition(a.position, b.position)) {
      return false;
    }
  }

  for (let i = 0; i < a.stops.length; i += 1) {
    if (!isSameStop(a.stops[i], b.stops[i])) {
      return false;
    }
  }

  return true;
}

/**
 * Creates the minimal 2-stop default Gradient used for the UI foundation PoC.
 * Includes one `srgb` stop and one `hsl` stop so both `@gradator/core` color
 * spaces can be verified directly.
 */
export function createDefaultPocGradient(): Gradient {
  return createLinearGradient({
    id: 'poc-gradient',
    repeating: false,
    direction: linearAngleDirection(angle(135, 'deg')),
    stops: [
      createColorStop({
        id: 'stop-start',
        color: srgb(56, 189, 248, 1),
        position: percentage(0),
      }),
      createColorStop({
        id: 'stop-end',
        color: hsl(262, 83, 58, 1),
        position: percentage(100),
      }),
    ],
  });
}

interface PendingTransaction {
  readonly id: number;
  readonly base: Gradient;
  readonly operationKey: string;
}

function matchesPendingTransaction(
  tx: PendingTransaction,
  target?: string | PendingTransactionMatcher,
): boolean {
  if (target === undefined) {
    return true;
  }
  if (typeof target === 'string') {
    return tx.operationKey === target;
  }
  if (target.transactionId !== undefined && tx.id !== target.transactionId) {
    return false;
  }
  if (target.operationKey !== undefined && tx.operationKey !== target.operationKey) {
    return false;
  }
  return true;
}

function extractColorStops(stops: readonly GradientStop[]): readonly ColorStop[] {
  const result: ColorStop[] = [];
  for (const stop of stops) {
    if (isColorStop(stop)) {
      result.push(stop);
    }
  }
  return result;
}

export function useGradientState(options?: UseGradientStateOptions) {
  const initial = options?.initialGradient ?? createDefaultPocGradient();
  const gradient = shallowRef<Gradient>(initial);
  const lastOperationError = shallowRef<GradientOperationError | null>(null);
  const commitCount = ref(0);
  const hasPendingCommit = ref(false);
  const activeTransactionRef = shallowRef<PendingTransactionInfo | null>(null);

  const initialColorStop = extractColorStops(initial.stops)[0];
  const selectedStopId = ref<string | null>(initialColorStop?.id ?? null);

  let nextTransactionId = 0;
  let pendingTransaction: PendingTransaction | null = null;

  const validation = computed(() => validateGradient(gradient.value));
  const serialization = computed(() => serializeGradient(gradient.value));
  const declaration = computed(() => serializeDeclaration(gradient.value));
  const serializedCss = computed(() => (serialization.value.ok ? serialization.value.css : null));
  const functionName = computed(() =>
    formatGradientFunctionName(gradient.value.kind, gradient.value.repeating),
  );
  const colorStops = computed<readonly ColorStop[]>(() => extractColorStops(gradient.value.stops));
  const selectedStop = computed<ColorStop | null>(() => {
    const stops = colorStops.value;
    if (stops.length === 0) {
      return null;
    }
    return stops.find((stop) => stop.id === selectedStopId.value) ?? stops[0];
  });

  const angleDegrees = computed<number | null>(() => {
    const current = gradient.value;
    if (current.kind === 'linear') {
      if (current.direction === undefined) {
        return 180;
      }
      if (current.direction.kind === 'angle' && current.direction.angle.unit === 'deg') {
        return current.direction.angle.value;
      }
      return null;
    }
    if (current.kind === 'conic') {
      if (current.angle === undefined) {
        return 0;
      }
      if (current.angle.unit === 'deg') {
        return current.angle.value;
      }
      return null;
    }
    return null;
  });

  function clearPendingState(): void {
    pendingTransaction = null;
    activeTransactionRef.value = null;
    hasPendingCommit.value = false;
  }

  function emitCommit(previous: Gradient, current: Gradient, reason: string): void {
    commitCount.value += 1;
    options?.onCommit?.({ previous, current, reason });
  }

  /**
   * Commits the pending live transaction if it matches `target` (`operationKey`
   * and/or `transactionId`) and structurally differs from its starting snapshot.
   * Delayed commits from superseded or unrelated operations are ignored.
   */
  function commitPending(target?: string | PendingTransactionMatcher, reason?: string): boolean {
    if (pendingTransaction === null || !matchesPendingTransaction(pendingTransaction, target)) {
      return false;
    }
    const { base, operationKey } = pendingTransaction;
    clearPendingState();

    const current = gradient.value;
    if (isSameGradient(base, current)) {
      return false;
    }

    emitCommit(base, current, reason ?? operationKey);
    return true;
  }

  /**
   * Cancels the pending live transaction and restores its starting snapshot
   * only when `target` matches the currently active transaction (`operationKey`
   * and/or `transactionId`). Stale cancels from other operations are ignored.
   */
  function cancelPending(target?: string | PendingTransactionMatcher): boolean {
    if (pendingTransaction === null || !matchesPendingTransaction(pendingTransaction, target)) {
      return false;
    }
    const { base } = pendingTransaction;
    clearPendingState();
    lastOperationError.value = null;

    if (gradient.value !== base) {
      gradient.value = base;
    }
    return true;
  }

  /**
   * Applies an immutable `@gradator/core` operation without running implicit
   * whole-gradient normalization so untouched stops, channels, and geometry
   * preserve both their values and object references.
   */
  function applyOperation(
    operation: (current: Gradient) => GradientOperationResult<Gradient>,
    applyOptions?: OperationApplyOptions,
  ): GradientStateOperationResult {
    const commit = applyOptions?.commit ?? true;
    const operationKey = applyOptions?.operationKey ?? applyOptions?.reason ?? 'update';
    const reason = applyOptions?.reason ?? operationKey;
    const requestedTxId = applyOptions?.transactionId;

    // Reject stale live updates belonging to a superseded transaction
    if (
      !commit &&
      requestedTxId !== undefined &&
      (pendingTransaction === null ||
        pendingTransaction.id !== requestedTxId ||
        pendingTransaction.operationKey !== operationKey)
    ) {
      return { ok: true, gradient: gradient.value };
    }

    // Flush any pending live edit before starting a different or discrete operation
    // so previous state never carries over into an unrelated transaction.
    if (
      pendingTransaction !== null &&
      (commit || pendingTransaction.operationKey !== operationKey)
    ) {
      commitPending(
        { operationKey: pendingTransaction.operationKey, transactionId: pendingTransaction.id },
        pendingTransaction.operationKey,
      );
    }

    const current = gradient.value;
    const result = operation(current);
    if (!result.ok) {
      lastOperationError.value = result.error;
      return result;
    }

    lastOperationError.value = null;
    const nextGradient = result.gradient;

    if (commit) {
      if (!isSameGradient(current, nextGradient)) {
        gradient.value = nextGradient;
        emitCommit(current, nextGradient, reason);
      }
      return { ok: true, gradient: gradient.value };
    }

    if (pendingTransaction === null) {
      nextTransactionId += 1;
      pendingTransaction = { id: nextTransactionId, base: current, operationKey };
      activeTransactionRef.value = { id: nextTransactionId, operationKey };
      hasPendingCommit.value = true;
    }

    if (!isSameGradient(current, nextGradient)) {
      gradient.value = nextGradient;
    }

    return { ok: true, gradient: gradient.value, transactionId: pendingTransaction.id };
  }

  function setKind(kind: GradientKind): GradientStateOperationResult {
    return applyOperation(
      (current) =>
        kind === 'conic'
          ? setGradientKind(current, 'conic', { incompatibleStopPosition: 'drop' })
          : setGradientKind(current, kind, { incompatibleStopPosition: 'convert-angle' }),
      { commit: true, operationKey: 'set-kind', reason: `set-kind:${kind}` },
    );
  }

  function setRepeating(repeating: boolean): GradientStateOperationResult {
    return applyOperation((current) => setCoreRepeating(current, repeating), {
      commit: true,
      operationKey: 'set-repeating',
      reason: 'set-repeating',
    });
  }

  function setAngleDegrees(
    degrees: number,
    editOptions?: LiveEditOptions,
  ): GradientStateOperationResult {
    const commit = editOptions?.commit ?? true;
    const normalizedDegrees = normalizeHue(degrees);
    const operationKey = editOptions?.operationKey ?? 'set-angle';
    return applyOperation(
      (current) => {
        if (current.kind === 'linear') {
          return setGradientKind(current, 'linear', {
            direction: linearAngleDirection(angle(normalizedDegrees, 'deg')),
          });
        }
        if (current.kind === 'conic') {
          return setGradientKind(current, 'conic', {
            angle: angle(normalizedDegrees, 'deg'),
          });
        }
        return { ok: true, gradient: current };
      },
      {
        commit,
        operationKey,
        transactionId: editOptions?.transactionId,
        reason: operationKey,
      },
    );
  }

  function setStopColor(
    stopId: string,
    color: Color,
    editOptions?: LiveEditOptions,
  ): GradientStateOperationResult {
    const commit = editOptions?.commit ?? true;
    const operationKey = editOptions?.operationKey ?? `stop-color:${stopId}`;
    return applyOperation((current) => updateStop(current, stopId, { color }), {
      commit,
      operationKey,
      transactionId: editOptions?.transactionId,
      reason: operationKey,
    });
  }

  function setStopPosition(
    stopId: string,
    percentValue: number,
    editOptions?: LiveEditOptions,
  ): GradientStateOperationResult {
    const commit = editOptions?.commit ?? true;
    const normalizedPercent = normalizeZero(percentValue);
    const operationKey = editOptions?.operationKey ?? `stop-position:${stopId}`;
    return applyOperation(
      (current) => updateStop(current, stopId, { position: percentage(normalizedPercent) }),
      {
        commit,
        operationKey,
        transactionId: editOptions?.transactionId,
        reason: operationKey,
      },
    );
  }

  function selectStop(stopId: string): void {
    if (colorStops.value.some((stop) => stop.id === stopId)) {
      selectedStopId.value = stopId;
    }
  }

  if (getCurrentScope()) {
    onScopeDispose(() => {
      commitPending(undefined, 'dispose');
    });
  }

  return {
    gradient: computed(() => gradient.value),
    selectedStopId: readonly(selectedStopId),
    lastOperationError: computed(() => lastOperationError.value),
    commitCount: readonly(commitCount),
    hasPendingCommit: readonly(hasPendingCommit),
    activeTransaction: computed(() => activeTransactionRef.value),
    validation,
    serialization,
    declaration,
    serializedCss,
    functionName,
    colorStops,
    selectedStop,
    angleDegrees,
    applyOperation,
    commitPending,
    cancelPending,
    setKind,
    setRepeating,
    setAngleDegrees,
    setStopColor,
    setStopPosition,
    selectStop,
  };
}
