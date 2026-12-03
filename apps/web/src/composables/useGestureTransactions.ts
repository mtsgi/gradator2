import type {
  GradientStateOperationResult,
  PendingTransactionMatcher,
} from './useGradientState.ts';

export interface GestureTransactionAdapter {
  readonly commitPending: (target?: string | PendingTransactionMatcher, reason?: string) => boolean;
  readonly cancelPending: (target?: string | PendingTransactionMatcher) => boolean;
}

const MAX_ORPHANED_SUPERSEDED_GESTURES = 1024;

/**
 * Correlates UI `gestureId`s with `useGradientState` `transactionId`s while
 * avoiding the fixed 64-entry eviction risk of `#18`.
 *
 * - Normal completion (`commit` / `cancel`) removes the gesture entry immediately.
 * - Superseded gestures (interrupted by another gesture or a discrete action)
 *   are recorded in `supersededGestures` until their terminal delayed `commit`
 *   or `cancel` arrives, rejecting any stale `live` updates in the meantime.
 */
export function useGestureTransactions(adapter: GestureTransactionAdapter) {
  const activeTransactions = new Map<number, number>();
  const supersededGestures = new Set<number>();

  function markSuperseded(gestureId: number): void {
    supersededGestures.add(gestureId);
    if (supersededGestures.size > MAX_ORPHANED_SUPERSEDED_GESTURES) {
      const oldest = supersededGestures.values().next().value;
      if (oldest !== undefined) {
        supersededGestures.delete(oldest);
      }
    }
  }

  /**
   * Marks all currently active live gestures as superseded (e.g. when a new
   * discrete operation or another gesture takes over).
   */
  function supersedeActive(exceptGestureId?: number): void {
    for (const activeGestureId of activeTransactions.keys()) {
      if (activeGestureId !== exceptGestureId) {
        activeTransactions.delete(activeGestureId);
        markSuperseded(activeGestureId);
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
    }) => GradientStateOperationResult,
  ): GradientStateOperationResult | null {
    if (supersededGestures.has(gestureId)) {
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
      return false;
    }

    const transactionId = activeTransactions.get(gestureId);
    activeTransactions.delete(gestureId);
    if (transactionId === undefined) {
      return false;
    }

    return adapter.commitPending({ operationKey, transactionId });
  }

  function cancel(operationKey: string, gestureId: number): boolean {
    if (supersededGestures.delete(gestureId)) {
      activeTransactions.delete(gestureId);
      return false;
    }

    const transactionId = activeTransactions.get(gestureId);
    activeTransactions.delete(gestureId);
    if (transactionId === undefined) {
      return false;
    }

    return adapter.cancelPending({ operationKey, transactionId });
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
