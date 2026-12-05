import {
  addStop,
  angle,
  createColorHint,
  createColorStop,
  createLinearGradient,
  duplicateStop,
  gradientPosition,
  hsl,
  isAnglePercentage,
  isCircleRadialRadiusSize,
  isColorHint,
  isColorStop,
  isEllipseRadialRadiiSize,
  isLengthPercentage,
  isRadialExtentSize,
  linearAngleDirection,
  moveStop,
  percentage,
  positionValue,
  radialExtentSize,
  removeStop,
  setRepeating as setCoreRepeating,
  setGradientKind,
  srgb,
  updateStop,
  validateGradient,
  type Angle,
  type AngleUnit,
  type CircleRadialSize,
  type Color,
  type ColorStop,
  type EllipseRadialSize,
  type Gradient,
  type GradientKind,
  type GradientOperationError,
  type GradientOperationFailure,
  type GradientOperationSuccess,
  type GradientPosition,
  type GradientStop,
  type HorizontalPosition,
  type Length,
  type LengthPercentage,
  type LinearDirection,
  type LinearGradientStop,
  type RadialExtent,
  type RadialShape,
  type RadialSize,
  type SetRadialGradientKindOptions,
  type StopPosition,
  type VerticalPosition,
} from '@gradator/core';
import { formatGradientFunctionName, serializeDeclaration, serializeGradient } from '@gradator/css';
import { computed, getCurrentScope, onScopeDispose, readonly, ref, shallowRef } from 'vue';
import { isSameColorValue, normalizeHue, normalizeZero } from '../lib/color-adapter.ts';
import {
  computeConicRepeatingPeriodInfo,
  conicPositionToPercent,
  convertConicAngleUnit,
  convertConicPositionUnit,
  inspectKindSwitchCompatibility,
  isConicPositionInRange,
  wrapAngleInUnit,
  type ConicRepeatingPeriodInfo,
  type ConicStopUnit,
  type KindSwitchCompatibilityPlan,
} from '../lib/conic-geometry.ts';
import {
  convertCustomRadialSizeForShape,
  isFiniteGradientPosition,
  isFiniteRadialSize,
  resolveExtentToCustomConversion,
  type RadialGeometryFailureReason,
} from '../lib/radial-geometry.ts';
import {
  canReorderStopWithNeighbor,
  computeRepeatingPeriodInfo,
  computeReorderedStopIndex,
  getStopRelativePercent,
  planStopAdditionAtPercent,
  planStopAdditionNearSelected,
  resolveNextSelectedStopIdAfterRemove,
  type RepeatingPeriodInfo,
} from '../lib/stop-helpers.ts';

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
  readonly gestureId?: number;
}

export interface PendingTransactionMatcher {
  readonly operationKey?: string;
  readonly transactionId?: number;
  readonly gestureId?: number;
}

export interface OperationApplyOptions {
  readonly commit?: boolean;
  readonly operationKey?: string;
  readonly transactionId?: number;
  readonly gestureId?: number;
  readonly reason?: string;
}

export interface LiveEditOptions {
  readonly commit?: boolean;
  readonly operationKey?: string;
  readonly transactionId?: number;
  readonly gestureId?: number;
}

export type RadialConversionKind =
  | 'exact'
  | 'preserved-unit'
  | 'fallback-extent'
  | 'fallback-replace';

export interface RadialFallbackOptions {
  /**
   * Must be explicitly set to `true` after user confirmation to replace
   * unresolvable Custom units with `farthest-corner` or substitute default
   * Custom radii when effective Extent radii cannot be resolved.
   */
  readonly allowFallbackReplace?: boolean;
}

export type RadialFallbackPrompt =
  | {
      readonly kind: 'shape-to-circle';
      readonly conversionKind: 'fallback-extent';
      readonly targetShape: RadialShape;
      readonly replacementSize: RadialSize;
    }
  | {
      readonly kind: 'extent-to-custom';
      readonly conversionKind: 'fallback-replace';
      readonly reason: RadialGeometryFailureReason;
      readonly unsupportedUnits: readonly string[];
      readonly replacementSize: RadialSize;
    };

export interface SetKindOptions {
  readonly incompatibleStopPosition?: 'error' | 'convert-angle' | 'drop';
  /**
   * Snapshot inspected when opening a confirmation dialog. If the live gradient
   * structurally differs at confirmation time, `setKind` rejects the switch
   * without applying unapproved conversions/deletions and returns a fresh plan.
   */
  readonly expectedGradient?: Gradient;
}

export interface KindSwitchConfirmationPrompt extends KindSwitchCompatibilityPlan {
  readonly isStaleReconfirm?: boolean;
}

export interface GradientStateOperationSuccess extends GradientOperationSuccess<Gradient> {
  readonly transactionId?: number;
  readonly stopId?: string;
  readonly conversionKind?: RadialConversionKind;
}

export interface GradientStateOperationFailure extends GradientOperationFailure {
  readonly conversionKind?: 'fallback-extent' | 'fallback-replace';
  readonly fallbackReason?: RadialGeometryFailureReason;
  readonly fallbackUnsupportedUnits?: readonly string[];
  readonly fallbackReplacementSize?: RadialSize;
  readonly kindSwitchPrompt?: KindSwitchCompatibilityPlan;
  readonly kindSwitchStale?: boolean;
}

export type GradientStateOperationResult =
  | GradientStateOperationSuccess
  | GradientStateOperationFailure;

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
 * Creates the default 2-stop `linear-gradient` for the product editor:
 * `135deg`, both stops in `srgb` (`#38bdf8` at `0%` -> `#8b5cf6` at `100%`)
 * for clean, consistent initial CSS output.
 */
export function createDefaultLinearGradient(): Gradient {
  return createLinearGradient({
    id: 'linear-default',
    repeating: false,
    direction: linearAngleDirection(angle(135, 'deg')),
    stops: [
      createColorStop({
        id: 'stop-1',
        color: srgb(56, 189, 248, 1),
        position: percentage(0),
      }),
      createColorStop({
        id: 'stop-2',
        color: srgb(139, 92, 246, 1),
        position: percentage(100),
      }),
    ],
  });
}

export interface SavedRadialGeometry {
  readonly shape?: RadialShape;
  readonly size?: RadialSize;
  readonly position?: GradientPosition;
}

export interface SavedConicGeometry {
  readonly angle?: Angle;
  readonly position?: GradientPosition;
}

export interface PreviewSize2D {
  readonly width: number;
  readonly height: number;
}

/**
 * Creates the explicit default Radial geometry (`ellipse farthest-corner at 50% 50%`)
 * used the first time a session switches to `radial`.
 */
export function createDefaultRadialGeometry(): {
  readonly shape: 'ellipse';
  readonly size: RadialSize;
  readonly position: GradientPosition;
} {
  return {
    shape: 'ellipse',
    size: radialExtentSize('farthest-corner'),
    position: gradientPosition(positionValue(percentage(50)), positionValue(percentage(50))),
  };
}

/**
 * Creates the explicit default Conic geometry (`from 0deg at 50% 50%`)
 * used the first time a session switches to `conic`.
 */
export function createDefaultConicGeometry(): {
  readonly angle: Angle;
  readonly position: GradientPosition;
} {
  return {
    angle: angle(0, 'deg'),
    position: gradientPosition(positionValue(percentage(50)), positionValue(percentage(50))),
  };
}

function buildRadialKindOptions(
  shape: RadialShape | undefined,
  size: RadialSize | undefined,
  position: GradientPosition | undefined,
  incompatibleStopPosition?: 'error' | 'convert-angle' | 'drop',
): SetRadialGradientKindOptions {
  const base = {
    position,
    ...(incompatibleStopPosition === undefined ? {} : { incompatibleStopPosition }),
  };

  if (shape === 'circle') {
    const circleSize: CircleRadialSize | undefined =
      size === undefined || isRadialExtentSize(size) || isCircleRadialRadiusSize(size)
        ? size
        : undefined;
    return {
      ...base,
      shape: 'circle',
      size: circleSize,
    };
  }

  if (shape === 'ellipse') {
    const ellipseSize: EllipseRadialSize | undefined =
      size === undefined || isRadialExtentSize(size) || isEllipseRadialRadiiSize(size)
        ? size
        : undefined;
    return {
      ...base,
      shape: 'ellipse',
      size: ellipseSize,
    };
  }

  return {
    ...base,
    shape: undefined,
    size,
  };
}

/**
 * Creates the minimal 2-stop PoC Gradient used for the `#18` UI foundation
 * regression harness. Includes one `srgb` stop and one `hsl` stop so both
 * `@gradator/core` color spaces can be verified directly.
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
  readonly gestureId?: number;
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
  if (target.gestureId !== undefined && tx.gestureId !== target.gestureId) {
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
  const initial = options?.initialGradient ?? createDefaultLinearGradient();
  const gradient = shallowRef<Gradient>(initial);
  const lastOperationError = shallowRef<GradientOperationError | null>(null);
  const commitCount = ref(0);
  const hasPendingCommit = ref(false);
  const activeTransactionRef = shallowRef<PendingTransactionInfo | null>(null);

  const initialColorStop = extractColorStops(initial.stops)[0];
  const selectedStopId = ref<string | null>(initialColorStop?.id ?? null);

  let nextTransactionId = 0;
  let nextStopSequence = 1;
  let pendingTransaction: PendingTransaction | null = null;

  // Session-only per-kind geometry memory so switching Linear <-> Radial <-> Conic
  // restores each kind's last edited geometry independently while stops, colors,
  // and repeating stay shared.
  let savedLinearDirection: LinearDirection | undefined =
    initial.kind === 'linear' ? initial.direction : linearAngleDirection(angle(135, 'deg'));
  let savedRadialGeometry: SavedRadialGeometry | null =
    initial.kind === 'radial'
      ? { shape: initial.shape, size: initial.size, position: initial.position }
      : null;
  let savedConicGeometry: SavedConicGeometry | null =
    initial.kind === 'conic' ? { angle: initial.angle, position: initial.position } : null;

  function allocateStopId(stops: readonly GradientStop[]): string {
    const existingIds = new Set(stops.map((stop) => stop.id));
    while (existingIds.has(`stop-${nextStopSequence}`)) {
      nextStopSequence += 1;
    }
    const id = `stop-${nextStopSequence}`;
    nextStopSequence += 1;
    return id;
  }

  const validation = computed(() => validateGradient(gradient.value));
  const serialization = computed(() => serializeGradient(gradient.value));
  const declaration = computed(() => serializeDeclaration(gradient.value));
  const serializedCss = computed(() => (serialization.value.ok ? serialization.value.css : null));
  const functionName = computed(() =>
    formatGradientFunctionName(gradient.value.kind, gradient.value.repeating),
  );
  const colorStops = computed<readonly ColorStop[]>(() => extractColorStops(gradient.value.stops));
  const canRemoveStop = computed(() => colorStops.value.length > 2);
  const conicRepeatingPeriod = computed<ConicRepeatingPeriodInfo | null>(() =>
    gradient.value.kind === 'conic' ? computeConicRepeatingPeriodInfo(gradient.value.stops) : null,
  );
  const repeatingPeriod = computed<RepeatingPeriodInfo | null>(() => {
    if (gradient.value.kind === 'conic') {
      const info = conicRepeatingPeriod.value;
      if (
        info !== null &&
        (info.status === 'active' || info.status === 'full' || info.status === 'degenerate') &&
        info.startPercent !== null &&
        info.endPercent !== null &&
        info.spanPercent !== null
      ) {
        return {
          startPercent: info.startPercent,
          endPercent: info.endPercent,
          spanPercent: info.spanPercent,
          isDegenerate: info.isDegenerate,
        };
      }
      return null;
    }
    return computeRepeatingPeriodInfo(colorStops.value);
  });
  const hasNonPercentStop = computed<boolean>(() =>
    gradient.value.stops.some((stop) => stop.position !== undefined && stop.position.unit !== '%'),
  );
  const hasOutOfRangeConicStop = computed<boolean>(
    () =>
      gradient.value.kind === 'conic' &&
      colorStops.value.some(
        (stop) =>
          stop.position !== undefined &&
          isAnglePercentage(stop.position) &&
          !isConicPositionInRange(stop.position),
      ),
  );
  const hasOmittedStopPosition = computed<boolean>(() =>
    colorStops.value.some((stop) => stop.position === undefined),
  );

  /**
   * Horizontal (`90deg`) CSS rendering for the Stop editing track, generated
   * through `@gradator/css`'s real Serializer while preserving `repeating` and
   * never mutating the underlying Gradient model or output CSS.
   *
   * - `linear`: preserves all stops verbatim.
   * - `radial`: suppresses track rendering when any stop specifies a `<length>`
   *   unit (measured along the radial ray rather than DOM width).
   * - `conic`: builds a temporary linear display model converting `<angle>` stop
   *   and hint positions to `%` (`1turn = 100%`) solely for track visualization;
   *   if any conversion overflows or fails serialization, falls back cleanly.
   */
  const horizontalTrackDisplay = computed<{
    readonly css: string | null;
    readonly fallbackReason: string | null;
  }>(() => {
    const current = gradient.value;
    if (current.kind === 'linear') {
      const horizontalLinear = createLinearGradient({
        id: current.id,
        repeating: current.repeating,
        direction: linearAngleDirection(angle(90, 'deg')),
        stops: current.stops,
      });
      const serialized = serializeGradient(horizontalLinear);
      return serialized.ok
        ? { css: serialized.css, fallbackReason: null }
        : {
            css: null,
            fallbackReason:
              '現在の Stop 構成ではトラック背景を生成できないため描画を省略しています（プレビュー・一覧・CSS 出力は維持されます）。',
          };
    }

    if (current.kind === 'radial') {
      if (current.stops.some((stop) => stop.position !== undefined && stop.position.unit !== '%')) {
        return {
          css: null,
          fallbackReason:
            '% 以外の単位を含む Stop があるため、トラック背景の描画を省略しています（プレビュー・一覧・CSS 出力では元の単位を保持します）。',
        };
      }
      const horizontalLinear = createLinearGradient({
        id: current.id,
        repeating: current.repeating,
        direction: linearAngleDirection(angle(90, 'deg')),
        stops: current.stops,
      });
      const serialized = serializeGradient(horizontalLinear);
      return serialized.ok
        ? { css: serialized.css, fallbackReason: null }
        : {
            css: null,
            fallbackReason:
              '現在の Stop 構成ではトラック背景を生成できないため描画を省略しています（プレビュー・一覧・CSS 出力は維持されます）。',
          };
    }

    // Conic temporary display model: map angle positions to % without mutating `current`
    const displayStops: LinearGradientStop[] = [];
    for (const stop of current.stops) {
      if (stop.position === undefined) {
        if (isColorStop(stop)) {
          displayStops.push(createColorStop({ id: stop.id, color: stop.color }));
        }
        continue;
      }
      if (!isAnglePercentage(stop.position)) {
        return {
          css: null,
          fallbackReason:
            'トラック表示用に換算できない位置単位を含むため、トラック背景の描画を省略しています（プレビュー・一覧・CSS 出力では元の値を保持します）。',
        };
      }
      const pct = conicPositionToPercent(stop.position);
      if (pct === null) {
        return {
          css: null,
          fallbackReason:
            '角度位置が数値範囲外で % へ換算できないため、トラック背景の描画を省略しています（一覧・CSS 出力は継続利用できます）。',
        };
      }
      if (isColorHint(stop)) {
        displayStops.push(createColorHint({ id: stop.id, position: percentage(pct) }));
      } else {
        displayStops.push(
          createColorStop({ id: stop.id, color: stop.color, position: percentage(pct) }),
        );
      }
    }

    const tempLinear = createLinearGradient({
      id: current.id,
      repeating: current.repeating,
      direction: linearAngleDirection(angle(90, 'deg')),
      stops: displayStops,
    });
    const serialized = serializeGradient(tempLinear);
    return serialized.ok
      ? { css: serialized.css, fallbackReason: null }
      : {
          css: null,
          fallbackReason:
            '現在の Stop 構成ではトラック背景を正確に生成できないため描画を省略しています（一覧・CSS 出力は継続利用できます）。',
        };
  });

  const horizontalTrackCss = computed<string | null>(() => horizontalTrackDisplay.value.css);
  const trackFallbackReason = computed<string | null>(
    () => horizontalTrackDisplay.value.fallbackReason,
  );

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
    operation: (current: Gradient) => GradientStateOperationResult,
    applyOptions?: OperationApplyOptions,
  ): GradientStateOperationResult {
    const commit = applyOptions?.commit ?? true;
    const operationKey = applyOptions?.operationKey ?? applyOptions?.reason ?? 'update';
    const reason = applyOptions?.reason ?? operationKey;
    const requestedTxId = applyOptions?.transactionId;
    const requestedGestureId = applyOptions?.gestureId;

    // Reject stale live updates belonging to a superseded transaction
    if (
      !commit &&
      requestedTxId !== undefined &&
      (pendingTransaction === null ||
        pendingTransaction.id !== requestedTxId ||
        pendingTransaction.operationKey !== operationKey ||
        (requestedGestureId !== undefined && pendingTransaction.gestureId !== requestedGestureId))
    ) {
      return { ok: true, gradient: gradient.value };
    }

    // Flush any pending live edit before starting a discrete operation, a
    // different operationKey, or a distinct gestureId on the same operationKey
    // so a subsequent cancel can never roll back the prior gesture's result.
    const isDifferentGesture =
      requestedGestureId !== undefined &&
      pendingTransaction !== null &&
      pendingTransaction.gestureId !== requestedGestureId;

    if (
      pendingTransaction !== null &&
      (commit || pendingTransaction.operationKey !== operationKey || isDifferentGesture)
    ) {
      commitPending(
        {
          operationKey: pendingTransaction.operationKey,
          transactionId: pendingTransaction.id,
          gestureId: pendingTransaction.gestureId,
        },
        pendingTransaction.operationKey,
      );
    }

    const current = gradient.value;
    const result = operation(current);
    if (!result.ok) {
      // Confirmation-required fallback / kind-switch gates are surfaced via
      // dedicated prompts rather than recording a persistent fatal error alert.
      if (
        result.conversionKind !== 'fallback-extent' &&
        result.conversionKind !== 'fallback-replace' &&
        result.kindSwitchPrompt === undefined
      ) {
        lastOperationError.value = result.error;
      }
      return result;
    }

    lastOperationError.value = null;
    const nextGradient = result.gradient;

    if (commit) {
      if (!isSameGradient(current, nextGradient)) {
        gradient.value = nextGradient;
        emitCommit(current, nextGradient, reason);
      }
      return result.conversionKind === undefined
        ? { ok: true, gradient: gradient.value }
        : { ok: true, gradient: gradient.value, conversionKind: result.conversionKind };
    }

    if (pendingTransaction === null) {
      nextTransactionId += 1;
      pendingTransaction =
        requestedGestureId === undefined
          ? { id: nextTransactionId, base: current, operationKey }
          : { id: nextTransactionId, base: current, operationKey, gestureId: requestedGestureId };
      activeTransactionRef.value =
        requestedGestureId === undefined
          ? { id: nextTransactionId, operationKey }
          : { id: nextTransactionId, operationKey, gestureId: requestedGestureId };
      hasPendingCommit.value = true;
    }

    if (!isSameGradient(current, nextGradient)) {
      gradient.value = nextGradient;
    }

    return result.conversionKind === undefined
      ? { ok: true, gradient: gradient.value, transactionId: pendingTransaction.id }
      : {
          ok: true,
          gradient: gradient.value,
          transactionId: pendingTransaction.id,
          conversionKind: result.conversionKind,
        };
  }

  function setKind(kind: GradientKind, kindOptions?: SetKindOptions): GradientStateOperationResult {
    return applyOperation(
      (current) => {
        if (current.kind === kind) {
          return { ok: true, gradient: current };
        }

        // Snapshot consistency gate: if the model changed between prompt creation
        // and user confirmation, NEVER apply unapproved conversions/deletions.
        if (
          kindOptions?.expectedGradient !== undefined &&
          !isSameGradient(current, kindOptions.expectedGradient)
        ) {
          const freshPlan = inspectKindSwitchCompatibility(current, kind);
          return {
            ok: false,
            error: {
              code: 'INCOMPATIBLE_STOP_POSITION',
              message: 'モデルが変更されたため、種別切替の影響を再確認する必要があります。',
            },
            kindSwitchPrompt: freshPlan,
            kindSwitchStale: true,
          };
        }

        const plan = inspectKindSwitchCompatibility(current, kind);
        const requestedStrategy = kindOptions?.incompatibleStopPosition ?? 'error';

        if (!plan.compatible && requestedStrategy === 'error') {
          return {
            ok: false,
            error: {
              code: 'INCOMPATIBLE_STOP_POSITION',
              message: plan.summary,
            },
            kindSwitchPrompt: plan,
          };
        }

        const result =
          kind === 'conic'
            ? (() => {
                const targetConic = savedConicGeometry ?? createDefaultConicGeometry();
                const conicStrategy = requestedStrategy === 'drop' ? 'drop' : 'error';
                return setGradientKind(current, 'conic', {
                  angle: targetConic.angle,
                  position: targetConic.position,
                  incompatibleStopPosition: conicStrategy,
                });
              })()
            : kind === 'linear'
              ? setGradientKind(current, 'linear', {
                  direction: savedLinearDirection,
                  incompatibleStopPosition: requestedStrategy,
                })
              : (() => {
                  const targetRadial = savedRadialGeometry ?? createDefaultRadialGeometry();
                  return setGradientKind(
                    current,
                    'radial',
                    buildRadialKindOptions(
                      targetRadial.shape,
                      targetRadial.size,
                      targetRadial.position,
                      requestedStrategy,
                    ),
                  );
                })();

        if (!result.ok) {
          return result;
        }

        // Validate switched gradient before committing or saving prior geometry.
        // If validation fails (e.g. non-finite overflow or structural error),
        // preserve the original gradient, selection, and saved geometries intact.
        const postValidation = validateGradient(result.gradient);
        if (!postValidation.valid) {
          return {
            ok: false,
            error: {
              code: 'INVALID_GEOMETRY',
              message:
                postValidation.errors[0]?.message ??
                '種別切替後のグラデーション検証に失敗したため元の状態を維持しました。',
            },
          };
        }

        if (current.kind === 'linear') {
          savedLinearDirection = current.direction;
        } else if (current.kind === 'radial') {
          savedRadialGeometry = {
            shape: current.shape,
            size: current.size,
            position: current.position,
          };
        } else if (current.kind === 'conic') {
          savedConicGeometry = {
            angle: current.angle,
            position: current.position,
          };
        }

        return result;
      },
      { commit: true, operationKey: 'set-kind', reason: `set-kind:${kind}` },
    );
  }

  function setRadialShape(
    nextShape: RadialShape,
    previewSize?: PreviewSize2D,
    shapeOptions?: RadialFallbackOptions,
  ): GradientStateOperationResult {
    return applyOperation(
      (current) => {
        if (current.kind !== 'radial') {
          return { ok: true, gradient: current };
        }

        let nextSize: RadialSize | undefined = current.size;
        let conversionKind: RadialConversionKind = 'exact';

        if (current.size !== undefined && !isRadialExtentSize(current.size)) {
          const converted = convertCustomRadialSizeForShape(
            current.size,
            nextShape,
            previewSize?.width ?? 0,
            previewSize?.height ?? 0,
          );
          conversionKind = converted.conversionKind;
          if (
            converted.conversionKind === 'fallback-extent' &&
            shapeOptions?.allowFallbackReplace !== true
          ) {
            return {
              ok: false,
              error: {
                code: 'INVALID_GEOMETRY',
                message:
                  'Custom radial size cannot be converted automatically; explicit replacement with farthest-corner is required.',
              },
              conversionKind: 'fallback-extent',
              fallbackReplacementSize: converted.size,
            };
          }
          nextSize = converted.size;
        }

        const updated = setGradientKind(
          current,
          'radial',
          buildRadialKindOptions(nextShape, nextSize, current.position),
        );
        return updated.ok ? { ...updated, conversionKind } : updated;
      },
      { commit: true, operationKey: 'radial-shape', reason: 'radial-shape' },
    );
  }

  function setRadialExtent(extent: RadialExtent): GradientStateOperationResult {
    return applyOperation(
      (current) => {
        if (current.kind !== 'radial') {
          return { ok: true, gradient: current };
        }
        return setGradientKind(
          current,
          'radial',
          buildRadialKindOptions(current.shape, radialExtentSize(extent), current.position),
        );
      },
      { commit: true, operationKey: 'radial-size', reason: 'radial-extent' },
    );
  }

  function setRadialCustomMode(
    previewSize: PreviewSize2D,
    customOptions?: RadialFallbackOptions,
  ): GradientStateOperationResult {
    return applyOperation(
      (current) => {
        if (current.kind !== 'radial') {
          return { ok: true, gradient: current };
        }
        if (current.size !== undefined && !isRadialExtentSize(current.size)) {
          return { ok: true, gradient: current, conversionKind: 'exact' };
        }

        const resolution = resolveExtentToCustomConversion(
          current,
          previewSize.width,
          previewSize.height,
        );
        if (resolution.conversionKind === 'fallback-replace') {
          if (customOptions?.allowFallbackReplace !== true) {
            return {
              ok: false,
              error: {
                code: 'INVALID_GEOMETRY',
                message:
                  'Effective radial extent radii cannot be resolved; explicit replacement is required.',
              },
              conversionKind: 'fallback-replace',
              fallbackReason: resolution.reason,
              fallbackUnsupportedUnits: resolution.unsupportedUnits,
              fallbackReplacementSize: resolution.replacementSize,
            };
          }
          const updated = setGradientKind(
            current,
            'radial',
            buildRadialKindOptions(current.shape, resolution.replacementSize, current.position),
          );
          return updated.ok ? { ...updated, conversionKind: 'fallback-replace' } : updated;
        }

        const updated = setGradientKind(
          current,
          'radial',
          buildRadialKindOptions(current.shape, resolution.size, current.position),
        );
        return updated.ok ? { ...updated, conversionKind: 'exact' } : updated;
      },
      { commit: true, operationKey: 'radial-size', reason: 'radial-custom-mode' },
    );
  }

  function setRadialSize(
    nextSize: RadialSize,
    editOptions?: LiveEditOptions,
  ): GradientStateOperationResult {
    const commit = editOptions?.commit ?? true;
    const operationKey = editOptions?.operationKey ?? 'radial-size';
    return applyOperation(
      (current) => {
        if (current.kind !== 'radial') {
          return { ok: true, gradient: current };
        }
        if (!isFiniteRadialSize(nextSize)) {
          return {
            ok: false,
            error: {
              code: 'INVALID_GEOMETRY',
              message: 'Radial size must contain finite non-negative numbers.',
            },
          };
        }
        return setGradientKind(
          current,
          'radial',
          buildRadialKindOptions(current.shape, nextSize, current.position),
        );
      },
      {
        commit,
        operationKey,
        transactionId: editOptions?.transactionId,
        gestureId: editOptions?.gestureId,
        reason: operationKey,
      },
    );
  }

  function setRadialPosition(
    nextPosition: GradientPosition,
    editOptions?: LiveEditOptions,
  ): GradientStateOperationResult {
    const commit = editOptions?.commit ?? true;
    const operationKey = editOptions?.operationKey ?? 'radial-center';
    return applyOperation(
      (current) => {
        if (current.kind !== 'radial') {
          return { ok: true, gradient: current };
        }
        if (!isFiniteGradientPosition(nextPosition)) {
          return {
            ok: false,
            error: {
              code: 'INVALID_GEOMETRY',
              message: 'Radial position must contain finite numbers.',
            },
          };
        }
        return setGradientKind(
          current,
          'radial',
          buildRadialKindOptions(current.shape, current.size, nextPosition),
        );
      },
      {
        commit,
        operationKey,
        transactionId: editOptions?.transactionId,
        gestureId: editOptions?.gestureId,
        reason: operationKey,
      },
    );
  }

  function setRadialPositionAxisPercent(
    axis: 'x' | 'y',
    percentValue: number,
    editOptions?: LiveEditOptions,
  ): GradientStateOperationResult {
    const commit = editOptions?.commit ?? true;
    const operationKey = editOptions?.operationKey ?? `radial-center-${axis}`;
    return applyOperation(
      (current) => {
        if (current.kind !== 'radial') {
          return { ok: true, gradient: current };
        }
        if (!Number.isFinite(percentValue)) {
          return {
            ok: false,
            error: {
              code: 'INVALID_GEOMETRY',
              message: 'Radial position percentage must be a finite number.',
            },
          };
        }
        const normalized = normalizeZero(percentValue);
        const nextValue = positionValue(percentage(normalized));
        const nextPos =
          axis === 'x'
            ? gradientPosition(nextValue, current.position?.y ?? positionValue(percentage(50)))
            : gradientPosition(current.position?.x ?? positionValue(percentage(50)), nextValue);
        return setGradientKind(
          current,
          'radial',
          buildRadialKindOptions(current.shape, current.size, nextPos),
        );
      },
      {
        commit,
        operationKey,
        transactionId: editOptions?.transactionId,
        gestureId: editOptions?.gestureId,
        reason: operationKey,
      },
    );
  }

  function resetRadialPosition(): GradientStateOperationResult {
    return setRadialPosition(
      gradientPosition(positionValue(percentage(50)), positionValue(percentage(50))),
      { commit: true, operationKey: 'radial-center-reset' },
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
        gestureId: editOptions?.gestureId,
        reason: operationKey,
      },
    );
  }

  function setConicAngle(
    nextAngle: Angle,
    editOptions?: LiveEditOptions & { readonly wrap?: boolean },
  ): GradientStateOperationResult {
    const commit = editOptions?.commit ?? true;
    const operationKey = editOptions?.operationKey ?? 'conic-angle';
    return applyOperation(
      (current) => {
        if (current.kind !== 'conic') {
          return { ok: true, gradient: current };
        }
        if (!Number.isFinite(nextAngle.value)) {
          return {
            ok: false,
            error: {
              code: 'INVALID_GEOMETRY',
              message: 'Conic start angle must be a finite number.',
            },
          };
        }
        const value =
          editOptions?.wrap === false
            ? normalizeZero(nextAngle.value)
            : wrapAngleInUnit(nextAngle.value, nextAngle.unit);
        return setGradientKind(current, 'conic', {
          angle: angle(value, nextAngle.unit),
          position: current.position,
        });
      },
      {
        commit,
        operationKey,
        transactionId: editOptions?.transactionId,
        gestureId: editOptions?.gestureId,
        reason: operationKey,
      },
    );
  }

  function setConicAngleUnit(nextUnit: AngleUnit): GradientStateOperationResult {
    return applyOperation(
      (current) => {
        if (current.kind !== 'conic') {
          return { ok: true, gradient: current };
        }
        const currentAngle = current.angle ?? angle(0, 'deg');
        const converted = convertConicAngleUnit(currentAngle, nextUnit);
        if (converted === null) {
          return {
            ok: false,
            error: {
              code: 'INVALID_GEOMETRY',
              message: 'Conic start angle cannot be converted to the requested unit.',
            },
          };
        }
        return setGradientKind(current, 'conic', {
          angle: converted,
          position: current.position,
        });
      },
      { commit: true, operationKey: 'conic-angle-unit', reason: 'conic-angle-unit' },
    );
  }

  function setConicPosition(
    nextPosition: GradientPosition,
    editOptions?: LiveEditOptions,
  ): GradientStateOperationResult {
    const commit = editOptions?.commit ?? true;
    const operationKey = editOptions?.operationKey ?? 'conic-center';
    return applyOperation(
      (current) => {
        if (current.kind !== 'conic') {
          return { ok: true, gradient: current };
        }
        if (!isFiniteGradientPosition(nextPosition)) {
          return {
            ok: false,
            error: {
              code: 'INVALID_GEOMETRY',
              message: 'Conic position must contain finite numbers.',
            },
          };
        }
        return setGradientKind(current, 'conic', {
          angle: current.angle,
          position: nextPosition,
        });
      },
      {
        commit,
        operationKey,
        transactionId: editOptions?.transactionId,
        gestureId: editOptions?.gestureId,
        reason: operationKey,
      },
    );
  }

  function setConicPositionAxisPercent(
    axis: 'x' | 'y',
    percentValue: number,
    editOptions?: LiveEditOptions,
  ): GradientStateOperationResult {
    const commit = editOptions?.commit ?? true;
    const operationKey = editOptions?.operationKey ?? `conic-center-${axis}`;
    return applyOperation(
      (current) => {
        if (current.kind !== 'conic') {
          return { ok: true, gradient: current };
        }
        if (!Number.isFinite(percentValue)) {
          return {
            ok: false,
            error: {
              code: 'INVALID_GEOMETRY',
              message: 'Conic position percentage must be a finite number.',
            },
          };
        }
        const normalized = normalizeZero(percentValue);
        const nextValue = positionValue(percentage(normalized));
        const nextPos =
          axis === 'x'
            ? gradientPosition(nextValue, current.position?.y ?? positionValue(percentage(50)))
            : gradientPosition(current.position?.x ?? positionValue(percentage(50)), nextValue);
        return setGradientKind(current, 'conic', {
          angle: current.angle,
          position: nextPos,
        });
      },
      {
        commit,
        operationKey,
        transactionId: editOptions?.transactionId,
        gestureId: editOptions?.gestureId,
        reason: operationKey,
      },
    );
  }

  function resetConicPosition(): GradientStateOperationResult {
    return setConicPosition(
      gradientPosition(positionValue(percentage(50)), positionValue(percentage(50))),
      { commit: true, operationKey: 'conic-center-reset' },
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
      gestureId: editOptions?.gestureId,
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
        gestureId: editOptions?.gestureId,
        reason: operationKey,
      },
    );
  }

  /**
   * Atomically updates a stop's position in its native unit (`% / deg / rad /
   * grad / turn` for Conic; `% / <length>` for Linear / Radial) and reorders
   * its array index if it strictly crosses comparable neighbors, within a single
   * `applyOperation()` transaction so cancel restores both position and order.
   */
  function setStopPositionValueAndOrder(
    stopId: string,
    nextPosition: StopPosition,
    editOptions?: LiveEditOptions,
  ): GradientStateOperationResult {
    const commit = editOptions?.commit ?? true;
    const operationKey = editOptions?.operationKey ?? `stop-position:${stopId}`;
    return applyOperation(
      (current) => {
        if (!Number.isFinite(nextPosition.value)) {
          return {
            ok: false,
            error: {
              code: 'INVALID_STOP_PATCH',
              message: 'Stop position value must be a finite number.',
              stopId,
            },
          };
        }

        const normalizedPosition: StopPosition =
          nextPosition.unit === '%'
            ? percentage(normalizeZero(nextPosition.value))
            : ({
                unit: nextPosition.unit,
                value: normalizeZero(nextPosition.value),
              } as StopPosition);

        let updated: GradientStateOperationResult;
        if (current.kind === 'conic') {
          if (!isAnglePercentage(normalizedPosition)) {
            return {
              ok: false,
              error: {
                code: 'INCOMPATIBLE_STOP_POSITION',
                message: `Stop position unit "${normalizedPosition.unit}" is incompatible with "conic" gradient.`,
                stopId,
              },
            };
          }
          updated = updateStop(current, stopId, { position: normalizedPosition });
        } else {
          if (!isLengthPercentage(normalizedPosition)) {
            return {
              ok: false,
              error: {
                code: 'INCOMPATIBLE_STOP_POSITION',
                message: `Stop position unit "${normalizedPosition.unit}" is incompatible with "${current.kind}" gradient.`,
                stopId,
              },
            };
          }
          updated = updateStop(current, stopId, { position: normalizedPosition });
        }

        if (!updated.ok) {
          return updated;
        }

        const updatedStop = updated.gradient.stops.find((stop) => stop.id === stopId);
        const relativePercent =
          updatedStop !== undefined
            ? getStopRelativePercent(updatedStop, updated.gradient.kind)
            : null;
        if (relativePercent === null) {
          return updated;
        }

        const targetIndex = computeReorderedStopIndex(
          updated.gradient.stops,
          stopId,
          relativePercent,
          updated.gradient.kind,
          normalizedPosition,
        );
        const currentIndex = updated.gradient.stops.findIndex((stop) => stop.id === stopId);
        if (targetIndex === -1 || targetIndex === currentIndex) {
          return updated;
        }
        return moveStop(updated.gradient, stopId, targetIndex);
      },
      {
        commit,
        operationKey,
        transactionId: editOptions?.transactionId,
        gestureId: editOptions?.gestureId,
        reason: operationKey,
      },
    );
  }

  /**
   * Atomically updates a stop's `%` position and reorders its array index if it
   * strictly crosses comparable neighbors, using `@gradator/core`'s
   * `updateStop()` and `moveStop()` within a single `applyOperation()` step.
   */
  function setStopPositionAndOrder(
    stopId: string,
    percentValue: number,
    editOptions?: LiveEditOptions,
  ): GradientStateOperationResult {
    return setStopPositionValueAndOrder(
      stopId,
      percentage(normalizeZero(percentValue)),
      editOptions,
    );
  }

  /**
   * Explicitly converts a Conic stop's position unit (`% / deg / rad / grad / turn`)
   * while preserving its exact relative angular position.
   */
  function setStopUnit(stopId: string, nextUnit: ConicStopUnit): GradientStateOperationResult {
    return applyOperation(
      (current) => {
        if (current.kind !== 'conic') {
          return { ok: true, gradient: current };
        }
        const target = current.stops.find((stop) => stop.id === stopId);
        if (
          target === undefined ||
          target.position === undefined ||
          !isAnglePercentage(target.position)
        ) {
          return { ok: true, gradient: current };
        }
        const converted = convertConicPositionUnit(target.position, nextUnit);
        if (converted === null) {
          return {
            ok: false,
            error: {
              code: 'INVALID_STOP_PATCH',
              message: `Stop "${stopId}" position cannot be converted to "${nextUnit}".`,
              stopId,
            },
          };
        }
        return updateStop(current, stopId, { position: converted });
      },
      {
        commit: true,
        operationKey: `stop-unit:${stopId}`,
        reason: `stop-unit:${stopId}`,
      },
    );
  }

  function addColorStopAt(
    percentValue: number,
    addOptions?: { readonly color?: Color },
  ): GradientStateOperationResult {
    let createdStopId: string | undefined;
    const result = applyOperation(
      (current) => {
        const plan = planStopAdditionAtPercent(
          current.stops,
          percentValue,
          selectedStopId.value,
          current.kind,
        );
        const id = allocateStopId(current.stops);
        createdStopId = id;
        const nextStop = createColorStop({
          id,
          color: addOptions?.color ?? plan.color,
          position: percentage(plan.percent),
        });
        return addStop(current, nextStop, { index: plan.index });
      },
      {
        commit: true,
        operationKey: 'add-stop',
        reason: 'add-stop',
      },
    );

    if (result.ok && createdStopId !== undefined) {
      selectedStopId.value = createdStopId;
      return { ...result, stopId: createdStopId };
    }
    return result;
  }

  function addColorStopNearSelected(): GradientStateOperationResult {
    let createdStopId: string | undefined;
    const result = applyOperation(
      (current) => {
        const plan = planStopAdditionNearSelected(
          current.stops,
          selectedStopId.value,
          current.kind,
        );
        const id = allocateStopId(current.stops);
        createdStopId = id;
        const nextStop = createColorStop({
          id,
          color: plan.color,
          position: percentage(plan.percent),
        });
        return addStop(current, nextStop, { index: plan.index });
      },
      {
        commit: true,
        operationKey: 'add-stop',
        reason: 'add-stop',
      },
    );

    if (result.ok && createdStopId !== undefined) {
      selectedStopId.value = createdStopId;
      return { ...result, stopId: createdStopId };
    }
    return result;
  }

  function duplicateColorStop(stopId: string): GradientStateOperationResult {
    let duplicatedId: string | undefined;
    const result = applyOperation(
      (current) => {
        const id = allocateStopId(current.stops);
        duplicatedId = id;
        return duplicateStop(current, stopId, { id });
      },
      {
        commit: true,
        operationKey: 'duplicate-stop',
        reason: 'duplicate-stop',
      },
    );

    if (result.ok && duplicatedId !== undefined) {
      selectedStopId.value = duplicatedId;
      return { ...result, stopId: duplicatedId };
    }
    return result;
  }

  function removeColorStop(stopId: string): GradientStateOperationResult {
    let nextSelectedId: string | null = selectedStopId.value;
    const result = applyOperation(
      (current) => {
        const currentColorStops = extractColorStops(current.stops);
        if (currentColorStops.length <= 2) {
          return { ok: true, gradient: current };
        }
        nextSelectedId = resolveNextSelectedStopIdAfterRemove(currentColorStops, stopId);
        return removeStop(current, stopId);
      },
      {
        commit: true,
        operationKey: 'remove-stop',
        reason: 'remove-stop',
      },
    );

    if (result.ok && selectedStopId.value === stopId) {
      selectedStopId.value = nextSelectedId;
    }
    return result;
  }

  function reorderStop(stopId: string, direction: 'prev' | 'next'): GradientStateOperationResult {
    return applyOperation(
      (current) => {
        if (!canReorderStopWithNeighbor(current.stops, stopId, direction, current.kind)) {
          return { ok: true, gradient: current };
        }
        const index = current.stops.findIndex((stop) => stop.id === stopId);
        const targetIndex = direction === 'prev' ? index - 1 : index + 1;
        return moveStop(current, stopId, targetIndex);
      },
      {
        commit: true,
        operationKey: 'reorder-stop',
        reason: 'reorder-stop',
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
    horizontalTrackCss,
    trackFallbackReason,
    functionName,
    colorStops,
    canRemoveStop,
    repeatingPeriod,
    conicRepeatingPeriod,
    hasNonPercentStop,
    hasOutOfRangeConicStop,
    hasOmittedStopPosition,
    selectedStop,
    angleDegrees,
    applyOperation,
    commitPending,
    cancelPending,
    setKind,
    setRepeating,
    setAngleDegrees,
    setRadialShape,
    setRadialExtent,
    setRadialCustomMode,
    setRadialSize,
    setRadialPosition,
    setRadialPositionAxisPercent,
    resetRadialPosition,
    setConicAngle,
    setConicAngleUnit,
    setConicPosition,
    setConicPositionAxisPercent,
    resetConicPosition,
    setStopColor,
    setStopPosition,
    setStopPositionAndOrder,
    setStopPositionValueAndOrder,
    setStopUnit,
    addColorStopAt,
    addColorStopNearSelected,
    duplicateColorStop,
    removeColorStop,
    reorderStop,
    selectStop,
  };
}
