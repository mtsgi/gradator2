let nextGestureId = 0;

/**
 * Generates a monotonically increasing identifier for a single UI interaction
 * gesture (pointer drag, range adjustment, or discrete edit) so delayed live,
 * commit, or cancel events can be correlated with their originating transaction.
 */
export function createGestureId(): number {
  nextGestureId += 1;
  return nextGestureId;
}
