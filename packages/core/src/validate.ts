import { isColorSpace } from './color.ts';
import { isGradientKind, type Gradient, type GradientKind } from './gradient.ts';
import {
  compareComparablePositionsConservative,
  getAnglePeriod,
  getStopPositionComparableGroup,
  isFiniteNumber,
  isHorizontalPositionEdgeValue,
  isHorizontalPositionKeywordValue,
  isKnownPositionUnit,
  isLinearSideOrCorner,
  isNonEmptyTrimmedString,
  isRadialExtent,
  isRadialShape,
  isRecord,
  isVerticalPositionEdgeValue,
  isVerticalPositionKeywordValue,
  isWithinPeriodicRange,
  provePositionLessThanOrEqual,
  type ComparablePositionGroup,
} from './normalize-validate-internal.ts';
import {
  isAngleUnit,
  isLengthUnit,
  isPercentageUnit,
  percentage,
  type AngleUnit,
  type LengthUnit,
  type PercentageUnit,
  type StopPosition,
} from './units.ts';
import type {
  GradientValidationError,
  GradientValidationErrorCode,
  GradientValidationIssue,
  GradientValidationResult,
  GradientValidationWarning,
  GradientValidationWarningCode,
} from './validation-result.ts';

interface IssueContext {
  readonly stopId?: string;
  readonly index?: number;
}

interface ValidationCollector {
  readonly issues: GradientValidationIssue[];
  readonly errors: GradientValidationError[];
  readonly warnings: GradientValidationWarning[];
  addError(
    code: GradientValidationErrorCode,
    message: string,
    path: string,
    context?: IssueContext,
  ): void;
  addWarning(
    code: GradientValidationWarningCode,
    message: string,
    path: string,
    context?: IssueContext,
  ): void;
}

function formatUnknown(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return `${value}`;
  }
  if (value === null) {
    return 'null';
  }
  if (value === undefined) {
    return 'undefined';
  }
  if (typeof value === 'symbol') {
    return value.description === undefined ? 'Symbol()' : `Symbol(${value.description})`;
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  return typeof value;
}

function createCollector(): ValidationCollector {
  const issues: GradientValidationIssue[] = [];
  const errors: GradientValidationError[] = [];
  const warnings: GradientValidationWarning[] = [];

  return {
    issues,
    errors,
    warnings,
    addError(code, message, path, context) {
      const issue: GradientValidationError = {
        severity: 'error',
        code,
        message,
        path,
        ...(context?.stopId === undefined ? {} : { stopId: context.stopId }),
        ...(context?.index === undefined ? {} : { index: context.index }),
      };
      issues.push(issue);
      errors.push(issue);
    },
    addWarning(code, message, path, context) {
      const issue: GradientValidationWarning = {
        severity: 'warning',
        code,
        message,
        path,
        ...(context?.stopId === undefined ? {} : { stopId: context.stopId }),
        ...(context?.index === undefined ? {} : { index: context.index }),
      };
      issues.push(issue);
      warnings.push(issue);
    },
  };
}

function buildResult(collector: ValidationCollector): GradientValidationResult {
  return {
    valid: collector.errors.length === 0,
    issues: collector.issues,
    errors: collector.errors,
    warnings: collector.warnings,
  };
}

function validateAngleObject(
  collector: ValidationCollector,
  angleValue: unknown,
  path: string,
  checkNormalizedRange: boolean,
): void {
  if (!isRecord(angleValue)) {
    collector.addError(
      'INVALID_UNIT',
      'Angle must be an object with numeric value and unit.',
      path,
    );
    return;
  }

  const unit: AngleUnit | undefined = isAngleUnit(angleValue.unit) ? angleValue.unit : undefined;
  if (unit === undefined) {
    collector.addError(
      'INVALID_UNIT',
      `Invalid angle unit "${formatUnknown(angleValue.unit)}". Expected one of deg, rad, grad, turn.`,
      path,
    );
  }

  const value: number | undefined = isFiniteNumber(angleValue.value) ? angleValue.value : undefined;
  if (value === undefined) {
    collector.addError(
      'NON_FINITE_VALUE',
      `Angle value must be a finite number (received ${formatUnknown(angleValue.value)}).`,
      path,
    );
  }

  if (unit !== undefined && value !== undefined && checkNormalizedRange) {
    const period = getAnglePeriod(unit);
    if (!isWithinPeriodicRange(value, period)) {
      collector.addWarning(
        'UNNORMALIZED_ANGLE',
        `Angle ${value}${unit} is outside normalized range [0, ${period}${unit}).`,
        path,
      );
    }
  }
}

function validateLengthObject(
  collector: ValidationCollector,
  lengthValue: unknown,
  path: string,
  disallowNegative: boolean,
): void {
  if (!isRecord(lengthValue)) {
    collector.addError(
      'INVALID_UNIT',
      'Length must be an object with numeric value and length unit.',
      path,
    );
    return;
  }

  const unit: LengthUnit | undefined = isLengthUnit(lengthValue.unit)
    ? lengthValue.unit
    : undefined;
  if (unit === undefined) {
    collector.addError(
      'INVALID_UNIT',
      `Invalid length unit "${formatUnknown(lengthValue.unit)}".`,
      path,
    );
  }

  const value: number | undefined = isFiniteNumber(lengthValue.value)
    ? lengthValue.value
    : undefined;
  if (value === undefined) {
    collector.addError(
      'NON_FINITE_VALUE',
      `Length value must be a finite number (received ${formatUnknown(lengthValue.value)}).`,
      path,
    );
  }

  if (disallowNegative && unit !== undefined && value !== undefined && value < 0) {
    collector.addError(
      'NEGATIVE_RADIAL_SIZE',
      `Radial radius cannot be negative (${value}${unit}).`,
      path,
    );
  }
}

function validateLengthPercentageObject(
  collector: ValidationCollector,
  valueObj: unknown,
  path: string,
  disallowNegative: boolean,
): void {
  if (!isRecord(valueObj)) {
    collector.addError(
      'INVALID_UNIT',
      'LengthPercentage must be an object with numeric value and length or percentage unit.',
      path,
    );
    return;
  }

  const unit: LengthUnit | PercentageUnit | undefined = isLengthUnit(valueObj.unit)
    ? valueObj.unit
    : isPercentageUnit(valueObj.unit)
      ? valueObj.unit
      : undefined;
  if (unit === undefined) {
    collector.addError(
      'INVALID_UNIT',
      `Invalid length-percentage unit "${formatUnknown(valueObj.unit)}".`,
      path,
    );
  }

  const value: number | undefined = isFiniteNumber(valueObj.value) ? valueObj.value : undefined;
  if (value === undefined) {
    collector.addError(
      'NON_FINITE_VALUE',
      `Value must be a finite number (received ${formatUnknown(valueObj.value)}).`,
      path,
    );
  }

  if (disallowNegative && unit !== undefined && value !== undefined && value < 0) {
    collector.addError(
      'NEGATIVE_RADIAL_SIZE',
      `Radial radius cannot be negative (${value}${unit}).`,
      path,
    );
  }
}

function validateHorizontalPosition(
  collector: ValidationCollector,
  pos: unknown,
  path: string,
): void {
  if (!isRecord(pos)) {
    collector.addError('INVALID_POSITION', 'Horizontal position must be an object.', path);
    return;
  }

  if (pos.kind === 'value') {
    validateLengthPercentageObject(collector, pos.value, `${path}.value`, false);
    return;
  }

  if (pos.kind === 'keyword') {
    if (!isHorizontalPositionKeywordValue(pos.keyword)) {
      collector.addError(
        'INVALID_POSITION',
        `Invalid horizontal position keyword "${formatUnknown(pos.keyword)}".`,
        `${path}.keyword`,
      );
    }
    return;
  }

  if (pos.kind === 'edge-offset') {
    if (!isHorizontalPositionEdgeValue(pos.edge)) {
      collector.addError(
        'INVALID_POSITION',
        `Invalid horizontal position edge "${formatUnknown(pos.edge)}".`,
        `${path}.edge`,
      );
    }
    validateLengthPercentageObject(collector, pos.offset, `${path}.offset`, false);
    return;
  }

  collector.addError(
    'INVALID_POSITION',
    `Invalid horizontal position kind "${formatUnknown(pos.kind)}".`,
    path,
  );
}

function validateVerticalPosition(
  collector: ValidationCollector,
  pos: unknown,
  path: string,
): void {
  if (!isRecord(pos)) {
    collector.addError('INVALID_POSITION', 'Vertical position must be an object.', path);
    return;
  }

  if (pos.kind === 'value') {
    validateLengthPercentageObject(collector, pos.value, `${path}.value`, false);
    return;
  }

  if (pos.kind === 'keyword') {
    if (!isVerticalPositionKeywordValue(pos.keyword)) {
      collector.addError(
        'INVALID_POSITION',
        `Invalid vertical position keyword "${formatUnknown(pos.keyword)}".`,
        `${path}.keyword`,
      );
    }
    return;
  }

  if (pos.kind === 'edge-offset') {
    if (!isVerticalPositionEdgeValue(pos.edge)) {
      collector.addError(
        'INVALID_POSITION',
        `Invalid vertical position edge "${formatUnknown(pos.edge)}".`,
        `${path}.edge`,
      );
    }
    validateLengthPercentageObject(collector, pos.offset, `${path}.offset`, false);
    return;
  }

  collector.addError(
    'INVALID_POSITION',
    `Invalid vertical position kind "${formatUnknown(pos.kind)}".`,
    path,
  );
}

function validateGradientPosition(
  collector: ValidationCollector,
  position: unknown,
  path: string,
): void {
  if (!isRecord(position)) {
    collector.addError('INVALID_POSITION', 'Gradient position must be an object.', path);
    return;
  }
  validateHorizontalPosition(collector, position.x, `${path}.x`);
  validateVerticalPosition(collector, position.y, `${path}.y`);
}

function validateLinearGeometry(
  collector: ValidationCollector,
  gradient: Record<string, unknown>,
): void {
  const direction = gradient.direction;
  if (direction === undefined) {
    return;
  }
  if (!isRecord(direction)) {
    collector.addError('INVALID_DIRECTION', 'Linear direction must be an object.', 'direction');
    return;
  }
  if (direction.kind === 'angle') {
    validateAngleObject(collector, direction.angle, 'direction.angle', true);
    return;
  }
  if (direction.kind === 'side-or-corner') {
    if (!isLinearSideOrCorner(direction.to)) {
      collector.addError(
        'INVALID_DIRECTION',
        `Invalid linear direction target "${formatUnknown(direction.to)}".`,
        'direction.to',
      );
    }
    return;
  }
  collector.addError(
    'INVALID_DIRECTION',
    `Invalid linear direction kind "${formatUnknown(direction.kind)}".`,
    'direction',
  );
}

function validateRadialGeometry(
  collector: ValidationCollector,
  gradient: Record<string, unknown>,
): void {
  const shape = gradient.shape;
  const hasValidShape = shape === undefined || isRadialShape(shape);
  if (!hasValidShape) {
    collector.addError(
      'INVALID_RADIAL_SHAPE',
      `Invalid radial shape "${formatUnknown(shape)}". Expected "circle" or "ellipse".`,
      'shape',
    );
  }

  const size = gradient.size;
  if (size !== undefined) {
    if (!isRecord(size)) {
      collector.addError('INVALID_RADIAL_SIZE', 'Radial size must be an object.', 'size');
    } else if (size.kind === 'extent') {
      if (!isRadialExtent(size.extent)) {
        collector.addError(
          'INVALID_RADIAL_SIZE',
          `Invalid radial extent "${formatUnknown(size.extent)}".`,
          'size.extent',
        );
      }
    } else if (size.kind === 'length') {
      if (shape === 'ellipse') {
        collector.addError(
          'INCOMPATIBLE_RADIAL_SIZE',
          'Radial size kind "length" is incompatible with radial shape "ellipse".',
          'size',
        );
      }
      validateLengthObject(collector, size.radius, 'size.radius', true);
    } else if (size.kind === 'radii') {
      if (shape === 'circle') {
        collector.addError(
          'INCOMPATIBLE_RADIAL_SIZE',
          'Radial size kind "radii" is incompatible with radial shape "circle".',
          'size',
        );
      }
      validateLengthPercentageObject(collector, size.x, 'size.x', true);
      validateLengthPercentageObject(collector, size.y, 'size.y', true);
    } else {
      collector.addError(
        'INVALID_RADIAL_SIZE',
        `Invalid radial size kind "${formatUnknown(size.kind)}".`,
        'size',
      );
    }
  }

  if (gradient.position !== undefined) {
    validateGradientPosition(collector, gradient.position, 'position');
  }
}

function validateConicGeometry(
  collector: ValidationCollector,
  gradient: Record<string, unknown>,
): void {
  if (gradient.angle !== undefined) {
    validateAngleObject(collector, gradient.angle, 'angle', true);
  }
  if (gradient.position !== undefined) {
    validateGradientPosition(collector, gradient.position, 'position');
  }
}

function validateColorChannel(
  collector: ValidationCollector,
  value: unknown,
  path: string,
  channelName: string,
  min: number,
  max: number,
  upperExclusive: boolean,
  context: IssueContext,
): void {
  if (!isFiniteNumber(value)) {
    collector.addError(
      'NON_FINITE_VALUE',
      `Color channel "${channelName}" must be a finite number (received ${formatUnknown(value)}).`,
      path,
      context,
    );
    return;
  }
  const outOfRange = upperExclusive ? value < min || value >= max : value < min || value > max;
  if (outOfRange) {
    const rangeLabel = upperExclusive ? `[${min}, ${max})` : `[${min}, ${max}]`;
    collector.addWarning(
      'COLOR_CHANNEL_OUT_OF_RANGE',
      `Color channel "${channelName}" (${value}) is outside range ${rangeLabel}.`,
      path,
      context,
    );
  }
}

function validateColor(
  collector: ValidationCollector,
  color: unknown,
  path: string,
  context: IssueContext,
): void {
  if (!isRecord(color) || !isColorSpace(color.space)) {
    collector.addError(
      'INVALID_COLOR',
      'Color must be an object with a supported color space ("srgb" or "hsl").',
      path,
      context,
    );
    return;
  }

  if (color.space === 'srgb') {
    validateColorChannel(collector, color.r, `${path}.r`, 'r', 0, 255, false, context);
    validateColorChannel(collector, color.g, `${path}.g`, 'g', 0, 255, false, context);
    validateColorChannel(collector, color.b, `${path}.b`, 'b', 0, 255, false, context);
    validateColorChannel(collector, color.alpha, `${path}.alpha`, 'alpha', 0, 1, false, context);
    return;
  }

  validateColorChannel(collector, color.h, `${path}.h`, 'h', 0, 360, true, context);
  validateColorChannel(collector, color.s, `${path}.s`, 's', 0, 100, false, context);
  validateColorChannel(collector, color.l, `${path}.l`, 'l', 0, 100, false, context);
  validateColorChannel(collector, color.alpha, `${path}.alpha`, 'alpha', 0, 1, false, context);
}

function validateStopPosition(
  collector: ValidationCollector,
  kind: GradientKind | null,
  position: unknown,
  path: string,
  context: IssueContext,
): StopPosition | null {
  if (!isRecord(position)) {
    collector.addError(
      'INVALID_UNIT',
      'Stop position must be an object with numeric value and unit.',
      path,
      context,
    );
    return null;
  }

  const unit = position.unit;
  let unitValid = false;
  if (!isKnownPositionUnit(unit)) {
    collector.addError(
      'INVALID_UNIT',
      `Invalid stop position unit "${formatUnknown(unit)}".`,
      path,
      context,
    );
  } else if (kind === 'conic') {
    if (isAngleUnit(unit) || isPercentageUnit(unit)) {
      unitValid = true;
    } else {
      collector.addError(
        'INCOMPATIBLE_STOP_POSITION',
        `Stop position unit "${formatUnknown(unit)}" is incompatible with "conic" gradient.`,
        path,
        context,
      );
    }
  } else if (kind === 'linear' || kind === 'radial') {
    if (isLengthUnit(unit) || isPercentageUnit(unit)) {
      unitValid = true;
    } else {
      collector.addError(
        'INCOMPATIBLE_STOP_POSITION',
        `Stop position unit "${formatUnknown(unit)}" is incompatible with "${kind}" gradient.`,
        path,
        context,
      );
    }
  } else {
    unitValid = true;
  }

  const valueValid = isFiniteNumber(position.value);
  if (!valueValid) {
    collector.addError(
      'NON_FINITE_VALUE',
      `Stop position value must be a finite number (received ${formatUnknown(position.value)}).`,
      path,
      context,
    );
  }

  if (!unitValid || !valueValid) {
    return null;
  }
  return position as unknown as StopPosition;
}

interface ParsedStopEntry {
  readonly index: number;
  readonly stopId?: string;
  readonly kind: 'color' | 'hint' | 'invalid';
  readonly position: StopPosition | null;
  readonly hasPosition: boolean;
}

function checkDegenerateRepeatingInterval(
  collector: ValidationCollector,
  kind: GradientKind,
  entries: readonly ParsedStopEntry[],
): void {
  if (entries.length < 2) {
    return;
  }
  const first = entries[0];
  const last = entries[entries.length - 1];
  if (first.kind !== 'color' || last.kind !== 'color') {
    return;
  }

  const firstPosition: StopPosition = first.position ?? percentage(0);

  for (let i = 1; i < entries.length; i += 1) {
    const entry = entries[i];
    const effectivePosition: StopPosition | null =
      i === entries.length - 1 ? (entry.position ?? percentage(100)) : entry.position;

    if (effectivePosition === null) {
      continue;
    }

    const leq = provePositionLessThanOrEqual(kind, effectivePosition, firstPosition);
    if (leq !== true) {
      return;
    }
  }

  collector.addWarning(
    'DEGENERATE_REPEATING_INTERVAL',
    'Repeating gradient has a non-positive effective repeat interval and degenerates to a solid color.',
    'stops',
  );
}

export function validateGradient(gradient: unknown): GradientValidationResult {
  const collector = createCollector();

  if (!isRecord(gradient)) {
    collector.addError('INVALID_GRADIENT', 'Gradient must be a non-null plain object.', '');
    return buildResult(collector);
  }

  if (!isNonEmptyTrimmedString(gradient.id)) {
    collector.addError('INVALID_GRADIENT_ID', 'Gradient id must be a non-empty string.', 'id');
  }

  const validKind: GradientKind | null = isGradientKind(gradient.kind) ? gradient.kind : null;
  if (validKind === null) {
    collector.addError(
      'INVALID_GRADIENT_KIND',
      `Invalid gradient kind "${formatUnknown(gradient.kind)}". Expected "linear", "radial", or "conic".`,
      'kind',
    );
  }

  if (typeof gradient.repeating !== 'boolean') {
    collector.addError(
      'INVALID_REPEATING',
      `Gradient repeating flag must be a boolean (received ${typeof gradient.repeating}).`,
      'repeating',
    );
  }

  if (validKind === 'linear') {
    validateLinearGeometry(collector, gradient);
  } else if (validKind === 'radial') {
    validateRadialGeometry(collector, gradient);
  } else if (validKind === 'conic') {
    validateConicGeometry(collector, gradient);
  }

  if (!Array.isArray(gradient.stops)) {
    collector.addError('INVALID_STOPS', 'Gradient stops must be an array.', 'stops');
    return buildResult(collector);
  }

  const stops: readonly unknown[] = gradient.stops;
  const seenStopIds = new Set<string>();
  const entries: ParsedStopEntry[] = [];
  let colorStopCount = 0;
  let hasStructuralStopError = false;
  let hasHintPlacementError = false;
  let hasPositionError = false;

  for (let i = 0; i < stops.length; i += 1) {
    if (!Object.hasOwn(stops, i)) {
      collector.addError(
        'INVALID_STOPS',
        `Stop at index ${i} is missing (sparse array hole).`,
        `stops[${i}]`,
        { index: i },
      );
      entries.push({ index: i, kind: 'invalid', position: null, hasPosition: false });
      hasStructuralStopError = true;
      continue;
    }

    const rawStop = stops[i];
    if (!isRecord(rawStop)) {
      collector.addError('INVALID_STOPS', `Stop at index ${i} must be an object.`, `stops[${i}]`, {
        index: i,
      });
      entries.push({ index: i, kind: 'invalid', position: null, hasPosition: false });
      hasStructuralStopError = true;
      continue;
    }

    const stopIdForContext = typeof rawStop.id === 'string' ? rawStop.id : undefined;
    const context: IssueContext = {
      ...(stopIdForContext === undefined ? {} : { stopId: stopIdForContext }),
      index: i,
    };

    if (!isNonEmptyTrimmedString(rawStop.id)) {
      collector.addError(
        'INVALID_STOP_ID',
        'Stop id must be a non-empty string.',
        `stops[${i}].id`,
        context,
      );
    } else if (seenStopIds.has(rawStop.id)) {
      collector.addError(
        'DUPLICATE_STOP_ID',
        `Duplicate stop id "${rawStop.id}".`,
        `stops[${i}].id`,
        context,
      );
    } else {
      seenStopIds.add(rawStop.id);
    }

    if (rawStop.kind === 'color') {
      colorStopCount += 1;
      validateColor(collector, rawStop.color, `stops[${i}].color`, context);

      let validPosition: StopPosition | null = null;
      const hasPosition = rawStop.position !== undefined;
      if (hasPosition) {
        validPosition = validateStopPosition(
          collector,
          validKind,
          rawStop.position,
          `stops[${i}].position`,
          context,
        );
        if (validPosition === null) {
          hasPositionError = true;
        }
      }

      entries.push({
        index: i,
        stopId: stopIdForContext,
        kind: 'color',
        position: validPosition,
        hasPosition,
      });
      continue;
    }

    if (rawStop.kind === 'hint') {
      const prevEntry = i > 0 ? entries[i - 1] : undefined;
      if (i === 0 || i === stops.length - 1 || prevEntry?.kind === 'hint') {
        collector.addError(
          'INVALID_COLOR_HINT_PLACEMENT',
          'Color hint must be placed strictly between two color stops.',
          `stops[${i}]`,
          context,
        );
        hasHintPlacementError = true;
      }

      let validPosition: StopPosition | null = null;
      if (rawStop.position === undefined) {
        collector.addError(
          'MISSING_COLOR_HINT_POSITION',
          'Color hint requires a defined position.',
          `stops[${i}].position`,
          context,
        );
        hasPositionError = true;
      } else {
        validPosition = validateStopPosition(
          collector,
          validKind,
          rawStop.position,
          `stops[${i}].position`,
          context,
        );
        if (validPosition === null) {
          hasPositionError = true;
        }
      }

      entries.push({
        index: i,
        stopId: stopIdForContext,
        kind: 'hint',
        position: validPosition,
        hasPosition: rawStop.position !== undefined,
      });
      continue;
    }

    collector.addError(
      'INVALID_STOP_KIND',
      `Invalid stop kind "${formatUnknown(rawStop.kind)}". Expected "color" or "hint".`,
      `stops[${i}].kind`,
      context,
    );
    entries.push({
      index: i,
      stopId: stopIdForContext,
      kind: 'invalid',
      position: null,
      hasPosition: false,
    });
    hasStructuralStopError = true;
  }

  if (colorStopCount < 2) {
    collector.addError(
      'INSUFFICIENT_COLOR_STOPS',
      `Gradient requires at least 2 color stops (found ${colorStopCount}).`,
      'stops',
    );
  }

  if (validKind !== null) {
    const maxColorStopPositionByGroup = new Map<ComparablePositionGroup, StopPosition>();

    for (const entry of entries) {
      if (entry.kind !== 'color' || entry.position === null) {
        continue;
      }
      const group = getStopPositionComparableGroup(validKind, entry.position);
      if (group === null) {
        continue;
      }
      const prevMax = maxColorStopPositionByGroup.get(group);
      if (prevMax === undefined) {
        maxColorStopPositionByGroup.set(group, entry.position);
        continue;
      }
      const cmp = compareComparablePositionsConservative(group, entry.position, prevMax);
      if (cmp === -1) {
        collector.addWarning(
          'UNORDERED_STOPS',
          `Color stop position ${entry.position.value}${entry.position.unit} precedes an earlier stop position ${prevMax.value}${prevMax.unit}.`,
          `stops[${entry.index}].position`,
          {
            ...(entry.stopId === undefined ? {} : { stopId: entry.stopId }),
            index: entry.index,
          },
        );
      } else if (cmp === 1) {
        maxColorStopPositionByGroup.set(group, entry.position);
      }
    }

    for (let i = 1; i < entries.length - 1; i += 1) {
      const entry = entries[i];
      if (entry.kind !== 'hint' || entry.position === null) {
        continue;
      }
      const prev = entries[i - 1];
      const next = entries[i + 1];
      if (prev.kind !== 'color' || next.kind !== 'color') {
        continue;
      }
      const hintGroup = getStopPositionComparableGroup(validKind, entry.position);
      if (hintGroup === null) {
        continue;
      }

      let outOfRange = false;
      if (prev.position !== null) {
        const prevGroup = getStopPositionComparableGroup(validKind, prev.position);
        if (
          prevGroup === hintGroup &&
          compareComparablePositionsConservative(hintGroup, entry.position, prev.position) === -1
        ) {
          outOfRange = true;
        }
      }
      if (!outOfRange && next.position !== null) {
        const nextGroup = getStopPositionComparableGroup(validKind, next.position);
        if (
          nextGroup === hintGroup &&
          compareComparablePositionsConservative(hintGroup, entry.position, next.position) === 1
        ) {
          outOfRange = true;
        }
      }

      if (outOfRange) {
        collector.addWarning(
          'COLOR_HINT_OUT_OF_RANGE',
          `Color hint position ${entry.position.value}${entry.position.unit} is outside the range of its adjacent color stops.`,
          `stops[${entry.index}].position`,
          {
            ...(entry.stopId === undefined ? {} : { stopId: entry.stopId }),
            index: entry.index,
          },
        );
      }
    }

    if (
      gradient.repeating === true &&
      colorStopCount >= 2 &&
      !hasStructuralStopError &&
      !hasHintPlacementError &&
      !hasPositionError
    ) {
      checkDegenerateRepeatingInterval(collector, validKind, entries);
    }
  }

  return buildResult(collector);
}

export function isValidGradient(gradient: unknown): gradient is Gradient {
  return validateGradient(gradient).valid;
}
