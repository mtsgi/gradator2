import type {
  GradientStateOperationResult,
  PendingTransactionMatcher,
} from './useGradientState.ts';

export interface GestureTransactionAdapter {
  readonly commitPending: (target?: string | PendingTransactionMatcher, reason?: string) => boolean;
  readonly cancelPending: (target?: string | PendingTransactionMatcher) => boolean;
}

const MAX_ORPHANED_GESTURES = 1024;

function addBounded(set: Set<number>, value: number): void {
  set.add(value);
  if (set.size > MAX_ORPHANED_GESTURES) {
    const oldest = set.values().next().value;
    if (oldest !== undefined) {
      set.delete(oldest);
    }
  }
}

/**
 * Correlates UI `gestureId`s with `useGradientState` `transactionId`s while
 * isolating distinct gestures even when they share the same `operationKey`
 * (e.g. Canvas angle handle vs AngleDial, Canvas stop vs StopTrack).
 *
 * - Each new `gestureId` supersedes any active gesture and passes its
 *   `gestureId` into `useGradientState` so the prior live transaction is
 *   flushed/committed before a separate transaction begins.
 * - Normal completion (`commit` / `cancel`) removes the active entry and marks
 *   the `gestureId` closed so late duplicate events cannot reopen it.
 * - Superseded gestures reject delayed `live` updates and clean up their
 *   superseded entry once their delayed `commit` / `cancel` arrives.
 */
export function useGestureTransactions(adapter: GestureTransactionAdapter) {
  const activeTransactions = new Map<number, number>();
  const supersededGestures = new Set<number>();
  const closedGestures = new Set<number>();

  /**
   * Marks all currently active live gestures as superseded (e.g. when a new
   * gesture or discrete operation takes over).
   */
  function supersedeActive(exceptGestureId?: number): void {
    for (const activeGestureId of activeTransactions.keys()) {
      if (activeGestureId !== exceptGestureId) {
        activeTransactions.delete(activeGestureId);
        addBounded(supersededGestures, activeGestureId);
      }
    }
  }

  function runLive(
    gestureId: number,
    operationKey: string,
    executor: (options: {
      readonly commit: false;
      readonly operationKey: string;
      readonly transactionId?: number;
      readonly gestureId: number;
    }) => GradientStateOperationResult,
  ): GradientStateOperationResult | null {
    if (supersededGestures.has(gestureId) || closedGestures.has(gestureId)) {
      return null;
    }

    let transactionId = activeTransactions.get(gestureId);
    if (transactionId === undefined) {
      supersedeActive(gestureId);
    }

    const result = executor({
      commit: false,
      operationKey,
      transactionId,
      gestureId,
    });

    if (result.ok && result.transactionId !== undefined) {
      transactionId = result.transactionId;
      activeTransactions.set(gestureId, transactionId);
    }

    return result;
  }

  function commit(operationKey: string, gestureId: number): boolean {
    if (supersededGestures.delete(gestureId)) {
      activeTransactions.delete(gestureId);
      addBounded(closedGestures, gestureId);
      return false;
    }
    if (closedGestures.has(gestureId)) {
      return false;
    }

    const transactionId = activeTransactions.get(gestureId);
    activeTransactions.delete(gestureId);
    addBounded(closedGestures, gestureId);
    if (transactionId === undefined) {
      return false;
    }

    return adapter.commitPending({ operationKey, transactionId, gestureId });
  }

  function cancel(operationKey: string, gestureId: number): boolean {
    if (supersededGestures.delete(gestureId)) {
      activeTransactions.delete(gestureId);
      addBounded(closedGestures, gestureId);
      return false;
    }
    if (closedGestures.has(gestureId)) {
      return false;
    }

    const transactionId = activeTransactions.get(gestureId);
    activeTransactions.delete(gestureId);
    addBounded(closedGestures, gestureId);
    if (transactionId === undefined) {
      return false;
    }

    return adapter.cancelPending({ operationKey, transactionId, gestureId });
  }

  function runDiscrete<TResult>(executor: () => TResult): TResult {
    supersedeActive();
    return executor();
  }

  return {
    runLive,
    commit,
    cancel,
    runDiscrete,
    supersedeActive,
    /** Exposed for diagnostic verification in unit tests */
    getActiveCount: () => activeTransactions.size,
    getSupersededCount: () => supersededGestures.size,
  };
}
