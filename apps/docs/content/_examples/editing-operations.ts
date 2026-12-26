import {
  addStop,
  angle,
  createColorStop,
  createLinearGradient,
  duplicateStop,
  isGradientOperationSuccess,
  moveStop,
  percentage,
  removeStop,
  setGradientKind,
  setRepeating,
  srgb,
  updateStop,
} from '@gradator/core';
import { isGradientSerializeSuccess, serializeGradient } from '@gradator/css';

export function runEditingOperationsExample(): {
  readonly stopIdsAfterEdit: readonly string[];
  readonly convertedLinearCss: string;
  readonly noOpPreservedReference: boolean;
} {
  const initial = createLinearGradient({
    id: 'editable',
    stops: [
      createColorStop({ id: 's1', color: srgb(56, 189, 248), position: percentage(0) }),
      createColorStop({ id: 's2', color: srgb(236, 72, 153), position: percentage(100) }),
    ],
  });

  const added = addStop(
    initial,
    createColorStop({ id: 's-mid', color: srgb(129, 140, 248), position: percentage(40) }),
    { index: 1 },
  );
  if (!isGradientOperationSuccess(added)) {
    throw new Error(added.error.message);
  }

  const duplicated = duplicateStop(added.gradient, 's-mid', {
    id: 's-mid-copy',
    position: percentage(60),
  });
  if (!isGradientOperationSuccess(duplicated)) {
    throw new Error(duplicated.error.message);
  }

  const moved = moveStop(duplicated.gradient, 's-mid-copy', 1);
  if (!isGradientOperationSuccess(moved)) {
    throw new Error(moved.error.message);
  }

  const updated = updateStop(moved.gradient, 's-mid-copy', { position: percentage(30) });
  if (!isGradientOperationSuccess(updated)) {
    throw new Error(updated.error.message);
  }

  const removed = removeStop(updated.gradient, 's-mid');
  if (!isGradientOperationSuccess(removed)) {
    throw new Error(removed.error.message);
  }

  const repeating = setRepeating(removed.gradient, true);
  if (!isGradientOperationSuccess(repeating)) {
    throw new Error(repeating.error.message);
  }

  // No-op operations return the exact same object reference (===)
  const noOp = setRepeating(repeating.gradient, true);
  const noOpPreservedReference =
    isGradientOperationSuccess(noOp) && noOp.gradient === repeating.gradient;

  // Switch to conic with an explicit angle, then convert back to linear with angle-to-% conversion
  const conic = setGradientKind(repeating.gradient, 'conic', {
    angle: angle(90, 'deg'),
    incompatibleStopPosition: 'drop',
  });
  if (!isGradientOperationSuccess(conic)) {
    throw new Error(conic.error.message);
  }

  const conicWithAngleStop = updateStop(conic.gradient, 's-mid-copy', {
    position: angle(180, 'deg'),
  });
  if (!isGradientOperationSuccess(conicWithAngleStop)) {
    throw new Error(conicWithAngleStop.error.message);
  }

  const backToLinear = setGradientKind(conicWithAngleStop.gradient, 'linear', {
    incompatibleStopPosition: 'convert-angle',
  });
  if (!isGradientOperationSuccess(backToLinear)) {
    throw new Error(backToLinear.error.message);
  }

  const serialized = serializeGradient(backToLinear.gradient);
  if (!isGradientSerializeSuccess(serialized)) {
    throw new Error(serialized.errors.map((issue) => issue.message).join('; '));
  }

  return {
    stopIdsAfterEdit: removed.gradient.stops.map((stop) => stop.id),
    convertedLinearCss: serialized.css,
    noOpPreservedReference,
  };
}
