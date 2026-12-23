import {
  circleRadialRadiusSize,
  createConicGradient,
  createLinearGradient,
  createRadialGradient,
  ellipseRadialRadiiSize,
  isLength,
  linearAngleDirection,
  linearSideOrCornerDirection,
  radialExtentSize,
  validateGradient,
  type Angle,
  type Gradient,
  type GradientKind,
  type GradientPosition,
  type LengthPercentage,
  type LinearDirection,
  type LinearSideOrCorner,
  type RadialExtent,
  type RadialShape,
  type RadialSize,
} from '@gradator/core';
import { UNSUPPORTED_CSS_VALUE_FUNCTIONS } from './parse-color.ts';
import {
  parseAngleAt,
  parseGradientPositionTokens,
  parseLengthPercentageAt,
} from './parse-position.ts';
import type {
  GradientParseError,
  GradientParseWarning,
  ParseError,
  ParseGradientResult,
  ParseIdGenerator,
  ParseSourceSpan,
  ParseWarning,
} from './parse-result.ts';
import {
  createIdAllocator,
  parseConicStops,
  parseLinearStops,
  parseRadialStops,
} from './parse-stops.ts';
import {
  extractFunctionCall,
  spanOfToken,
  spanOfTokens,
  splitTopLevelByComma,
  type ExtractedFunctionCall,
  type SignificantToken,
} from './parse-tokenizer.ts';

interface GradientFunctionDescriptor {
  readonly kind: GradientKind;
  readonly repeating: boolean;
}

const GRADIENT_FUNCTIONS: Readonly<Record<string, GradientFunctionDescriptor>> = {
  'linear-gradient': { kind: 'linear', repeating: false },
  'repeating-linear-gradient': { kind: 'linear', repeating: true },
  'radial-gradient': { kind: 'radial', repeating: false },
  'repeating-radial-gradient': { kind: 'radial', repeating: true },
  'conic-gradient': { kind: 'conic', repeating: false },
  'repeating-conic-gradient': { kind: 'conic', repeating: true },
};

const UNSUPPORTED_IMAGE_OR_GRADIENT_FUNCTIONS: ReadonlySet<string> = new Set<string>([
  '-webkit-linear-gradient',
  '-moz-linear-gradient',
  '-o-linear-gradient',
  '-ms-linear-gradient',
  '-webkit-radial-gradient',
  '-moz-radial-gradient',
  '-o-radial-gradient',
  '-ms-radial-gradient',
  '-webkit-repeating-linear-gradient',
  '-moz-repeating-linear-gradient',
  '-webkit-repeating-radial-gradient',
  '-moz-repeating-radial-gradient',
  '-webkit-gradient',
  'image-set',
  '-webkit-image-set',
  'cross-fade',
  '-webkit-cross-fade',
  'image',
  'element',
  'paint',
  'url',
  'var',
  'env',
]);

const RADIAL_SHAPE_SET: ReadonlySet<string> = new Set<string>(['circle', 'ellipse']);

const RADIAL_EXTENT_SET: ReadonlySet<string> = new Set<string>([
  'closest-side',
  'farthest-side',
  'closest-corner',
  'farthest-corner',
]);

function createError(
  code: GradientParseError['code'],
  message: string,
  span: ParseSourceSpan,
): GradientParseError {
  return {
    severity: 'error',
    code,
    message,
    span,
  };
}

function fail(
  error: GradientParseError,
  warnings: readonly ParseWarning[] = [],
): ParseGradientResult {
  return {
    ok: false,
    errors: [error],
    warnings,
  };
}

function findTopLevelIdent(tokens: readonly SignificantToken[], lowerName: string): number {
  let depth = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.kind === 'function' || token.kind === 'lparen') {
      depth += 1;
      continue;
    }
    if (token.kind === 'rparen') {
      depth -= 1;
      continue;
    }
    if (depth === 0 && token.kind === 'ident' && token.lowerValue === lowerName) {
      return i;
    }
  }
  return -1;
}

function checkColorInterpolationUnsupported(
  tokens: readonly SignificantToken[],
  fallbackSpan: ParseSourceSpan,
): GradientParseError | null {
  const inIndex = findTopLevelIdent(tokens, 'in');
  if (inIndex === -1) {
    return null;
  }
  return createError(
    'UNSUPPORTED_SYNTAX',
    'CSS gradient color interpolation method ("in <color-space>") is not supported.',
    spanOfTokens(tokens.slice(inIndex), fallbackSpan),
  );
}

type LinearPreludeResult =
  | { readonly kind: 'none' }
  | { readonly kind: 'parsed'; readonly direction: LinearDirection }
  | { readonly kind: 'error'; readonly error: GradientParseError };

function parseLinearPrelude(
  segment: readonly SignificantToken[],
  fallbackSpan: ParseSourceSpan,
): LinearPreludeResult {
  if (segment.length === 0) {
    return { kind: 'none' };
  }

  const interpError = checkColorInterpolationUnsupported(segment, fallbackSpan);
  if (interpError !== null) {
    return { kind: 'error', error: interpError };
  }

  const segSpan = spanOfTokens(segment, fallbackSpan);
  const first = segment[0];

  // `to <side-or-corner>`
  if (first.kind === 'ident' && first.lowerValue === 'to') {
    const rest = segment.slice(1);
    if (rest.length === 0) {
      return {
        kind: 'error',
        error: createError(
          'SYNTAX_ERROR',
          'Expected side or corner keyword after "to" in linear-gradient().',
          segSpan,
        ),
      };
    }
    if (rest.length > 2) {
      return {
        kind: 'error',
        error: createError(
          'INVALID_VALUE',
          'Too many keywords after "to" in linear-gradient() direction.',
          spanOfTokens(rest, segSpan),
        ),
      };
    }
    for (const token of rest) {
      if (token.kind !== 'ident') {
        return {
          kind: 'error',
          error: createError(
            'INVALID_VALUE',
            'Expected side keyword (top, right, bottom, left) after "to".',
            spanOfToken(token),
          ),
        };
      }
    }

    const k1 = (rest[0] as Extract<SignificantToken, { kind: 'ident' }>).lowerValue;
    if (rest.length === 1) {
      if (k1 === 'top' || k1 === 'right' || k1 === 'bottom' || k1 === 'left') {
        return { kind: 'parsed', direction: linearSideOrCornerDirection(k1) };
      }
      return {
        kind: 'error',
        error: createError(
          'INVALID_VALUE',
          `Invalid linear-gradient direction keyword "to ${rest[0].kind === 'ident' ? rest[0].value : ''}".`,
          segSpan,
        ),
      };
    }

    const k2 = (rest[1] as Extract<SignificantToken, { kind: 'ident' }>).lowerValue;
    const isVert1 = k1 === 'top' || k1 === 'bottom';
    const isHoriz1 = k1 === 'left' || k1 === 'right';
    const isVert2 = k2 === 'top' || k2 === 'bottom';
    const isHoriz2 = k2 === 'left' || k2 === 'right';

    if (isVert1 && isHoriz2) {
      return {
        kind: 'parsed',
        direction: linearSideOrCornerDirection(`${k1} ${k2}` as LinearSideOrCorner),
      };
    }
    if (isHoriz1 && isVert2) {
      // Normalize horizontal-first corner order (e.g. "to right top") to Core's vertical-first order ("top right").
      return {
        kind: 'parsed',
        direction: linearSideOrCornerDirection(`${k2} ${k1}` as LinearSideOrCorner),
      };
    }

    return {
      kind: 'error',
      error: createError(
        'INVALID_VALUE',
        `Invalid linear-gradient corner direction "to ${k1} ${k2}".`,
        segSpan,
      ),
    };
  }

  // `<angle>` (including unitless 0)
  if (first.kind === 'dimension' || first.kind === 'number') {
    const angleRes = parseAngleAt(segment, 0, segSpan);
    if (!angleRes.ok) {
      return { kind: 'error', error: angleRes.error };
    }
    if (angleRes.nextIndex !== segment.length) {
      return {
        kind: 'error',
        error: createError(
          'SYNTAX_ERROR',
          'Unexpected extra token in linear-gradient() direction prelude.',
          spanOfTokens(segment.slice(angleRes.nextIndex), segSpan),
        ),
      };
    }
    return { kind: 'parsed', direction: linearAngleDirection(angleRes.value) };
  }

  return { kind: 'none' };
}

type RadialPreludeResult =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'parsed';
      readonly shape?: RadialShape;
      readonly size?: RadialSize;
      readonly position?: GradientPosition;
    }
  | { readonly kind: 'error'; readonly error: GradientParseError };

function startsRadialPrelude(segment: readonly SignificantToken[]): boolean {
  if (segment.length === 0) {
    return false;
  }
  const first = segment[0];
  if (first.kind === 'ident') {
    return (
      RADIAL_SHAPE_SET.has(first.lowerValue) ||
      RADIAL_EXTENT_SET.has(first.lowerValue) ||
      first.lowerValue === 'at' ||
      first.lowerValue === 'in'
    );
  }
  if (first.kind === 'dimension' || first.kind === 'number' || first.kind === 'percentage') {
    return true;
  }
  return false;
}

function parseRadialPrelude(
  segment: readonly SignificantToken[],
  fallbackSpan: ParseSourceSpan,
): RadialPreludeResult {
  if (segment.length === 0) {
    return { kind: 'none' };
  }

  const interpError = checkColorInterpolationUnsupported(segment, fallbackSpan);
  if (interpError !== null) {
    return { kind: 'error', error: interpError };
  }

  if (!startsRadialPrelude(segment)) {
    return { kind: 'none' };
  }

  const segSpan = spanOfTokens(segment, fallbackSpan);

  // Locate top-level "at" keyword (at most one)
  let atIndex = -1;
  let depth = 0;
  for (let i = 0; i < segment.length; i += 1) {
    const token = segment[i];
    if (token.kind === 'function' || token.kind === 'lparen') {
      depth += 1;
      continue;
    }
    if (token.kind === 'rparen') {
      depth -= 1;
      continue;
    }
    if (depth === 0 && token.kind === 'ident' && token.lowerValue === 'at') {
      if (atIndex !== -1) {
        return {
          kind: 'error',
          error: createError(
            'SYNTAX_ERROR',
            'Duplicate "at" keyword in radial-gradient() prelude.',
            spanOfToken(token),
          ),
        };
      }
      atIndex = i;
    }
  }

  const shapeSizeTokens = atIndex === -1 ? segment : segment.slice(0, atIndex);
  let position: GradientPosition | undefined;

  if (atIndex !== -1) {
    const positionTokens = segment.slice(atIndex + 1);
    const posRes = parseGradientPositionTokens(positionTokens, spanOfToken(segment[atIndex]));
    if (!posRes.ok) {
      return { kind: 'error', error: posRes.error };
    }
    position = posRes.position;
  }

  let shape: RadialShape | undefined;
  let size: RadialSize | undefined;

  let i = 0;
  while (i < shapeSizeTokens.length) {
    const token = shapeSizeTokens[i];
    const tokenSpan = spanOfToken(token);

    if (token.kind === 'ident' && RADIAL_SHAPE_SET.has(token.lowerValue)) {
      if (shape !== undefined) {
        return {
          kind: 'error',
          error: createError(
            'INVALID_VALUE',
            `Duplicate radial shape "${token.value}" in radial-gradient() prelude.`,
            tokenSpan,
          ),
        };
      }
      shape = token.lowerValue as RadialShape;
      i += 1;
      continue;
    }

    if (token.kind === 'ident' && RADIAL_EXTENT_SET.has(token.lowerValue)) {
      if (size !== undefined) {
        return {
          kind: 'error',
          error: createError(
            'INVALID_VALUE',
            `Duplicate radial size "${token.value}" in radial-gradient() prelude.`,
            tokenSpan,
          ),
        };
      }
      size = radialExtentSize(token.lowerValue as RadialExtent);
      i += 1;
      continue;
    }

    if (token.kind === 'function' && UNSUPPORTED_CSS_VALUE_FUNCTIONS.has(token.lowerName)) {
      const call = extractFunctionCall(shapeSizeTokens, i);
      return {
        kind: 'error',
        error: createError(
          'UNSUPPORTED_SYNTAX',
          `CSS function "${token.name}()" is not supported in radial-gradient() size.`,
          call === null ? tokenSpan : call.span,
        ),
      };
    }

    // Custom explicit size: <length> (1 value, circle) or <length-percentage>{2} (2 values, ellipse)
    if (token.kind === 'dimension' || token.kind === 'number' || token.kind === 'percentage') {
      if (size !== undefined) {
        return {
          kind: 'error',
          error: createError(
            'INVALID_VALUE',
            'Duplicate radial size specification in radial-gradient() prelude.',
            tokenSpan,
          ),
        };
      }

      const firstSizeRes = parseLengthPercentageAt(shapeSizeTokens, i, segSpan);
      if (!firstSizeRes.ok) {
        return { kind: 'error', error: firstSizeRes.error };
      }
      if (firstSizeRes.value.value < 0) {
        return {
          kind: 'error',
          error: createError(
            'INVALID_VALUE',
            `Radial gradient radius cannot be negative (${firstSizeRes.value.value}${firstSizeRes.value.unit}).`,
            firstSizeRes.span,
          ),
        };
      }

      const nextIdx = firstSizeRes.nextIndex;
      const nextToken = shapeSizeTokens[nextIdx];

      // Check if a second length-percentage (or unsupported function) immediately follows
      if (
        nextToken !== undefined &&
        (nextToken.kind === 'dimension' ||
          nextToken.kind === 'number' ||
          nextToken.kind === 'percentage' ||
          (nextToken.kind === 'function' &&
            UNSUPPORTED_CSS_VALUE_FUNCTIONS.has(nextToken.lowerName)))
      ) {
        const secondSizeRes = parseLengthPercentageAt(shapeSizeTokens, nextIdx, segSpan);
        if (!secondSizeRes.ok) {
          return { kind: 'error', error: secondSizeRes.error };
        }
        if (secondSizeRes.value.value < 0) {
          return {
            kind: 'error',
            error: createError(
              'INVALID_VALUE',
              `Radial gradient radius cannot be negative (${secondSizeRes.value.value}${secondSizeRes.value.unit}).`,
              secondSizeRes.span,
            ),
          };
        }
        size = ellipseRadialRadiiSize(
          firstSizeRes.value as LengthPercentage,
          secondSizeRes.value as LengthPercentage,
        );
        i = secondSizeRes.nextIndex;
        continue;
      }

      // Single explicit radius must be a <length>, not a <percentage>
      if (!isLength(firstSizeRes.value)) {
        return {
          kind: 'error',
          error: createError(
            'INVALID_VALUE',
            'Single <percentage> is not a valid radial-gradient() size. Use a single <length> for circle or two <length-percentage> values for ellipse.',
            firstSizeRes.span,
          ),
        };
      }

      size = circleRadialRadiusSize(firstSizeRes.value);
      i = nextIdx;
      continue;
    }

    return {
      kind: 'error',
      error: createError(
        'INVALID_VALUE',
        'Unexpected token in radial-gradient() prelude.',
        tokenSpan,
      ),
    };
  }

  // Validate shape vs explicit size compatibility
  if (shape === 'ellipse' && size !== undefined && size.kind === 'length') {
    return {
      kind: 'error',
      error: createError(
        'INVALID_VALUE',
        'Radial shape "ellipse" cannot be combined with a single <length> radius.',
        segSpan,
      ),
    };
  }
  if (shape === 'circle' && size !== undefined && size.kind === 'radii') {
    return {
      kind: 'error',
      error: createError(
        'INVALID_VALUE',
        'Radial shape "circle" cannot be combined with two-value radii size.',
        segSpan,
      ),
    };
  }

  return {
    kind: 'parsed',
    ...(shape === undefined ? {} : { shape }),
    ...(size === undefined ? {} : { size }),
    ...(position === undefined ? {} : { position }),
  };
}

type ConicPreludeResult =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'parsed';
      readonly angle?: Angle;
      readonly position?: GradientPosition;
    }
  | { readonly kind: 'error'; readonly error: GradientParseError };

function parseConicPrelude(
  segment: readonly SignificantToken[],
  fallbackSpan: ParseSourceSpan,
): ConicPreludeResult {
  if (segment.length === 0) {
    return { kind: 'none' };
  }

  const interpError = checkColorInterpolationUnsupported(segment, fallbackSpan);
  if (interpError !== null) {
    return { kind: 'error', error: interpError };
  }

  const first = segment[0];
  if (first.kind !== 'ident' || (first.lowerValue !== 'from' && first.lowerValue !== 'at')) {
    return { kind: 'none' };
  }

  const segSpan = spanOfTokens(segment, fallbackSpan);
  let index = 0;
  let parsedAngle: Angle | undefined;
  let parsedPosition: GradientPosition | undefined;

  if (first.lowerValue === 'from') {
    const angleRes = parseAngleAt(segment, 1, spanOfToken(first));
    if (!angleRes.ok) {
      return { kind: 'error', error: angleRes.error };
    }
    parsedAngle = angleRes.value;
    index = angleRes.nextIndex;
  }

  if (index < segment.length) {
    const next = segment[index];
    if (next.kind === 'ident' && next.lowerValue === 'at') {
      const posRes = parseGradientPositionTokens(segment.slice(index + 1), spanOfToken(next));
      if (!posRes.ok) {
        return { kind: 'error', error: posRes.error };
      }
      parsedPosition = posRes.position;
      index = segment.length;
    } else if (next.kind === 'ident' && next.lowerValue === 'from') {
      return {
        kind: 'error',
        error: createError(
          'INVALID_VALUE',
          '"from <angle>" must appear before "at <position>" in conic-gradient().',
          spanOfToken(next),
        ),
      };
    } else {
      return {
        kind: 'error',
        error: createError(
          'SYNTAX_ERROR',
          'Unexpected token in conic-gradient() prelude.',
          spanOfTokens(segment.slice(index), segSpan),
        ),
      };
    }
  }

  return {
    kind: 'parsed',
    ...(parsedAngle === undefined ? {} : { angle: parsedAngle }),
    ...(parsedPosition === undefined ? {} : { position: parsedPosition }),
  };
}

function finalizeWithCoreValidation(
  gradient: Gradient,
  parserWarnings: readonly GradientParseWarning[],
): ParseGradientResult {
  const validation = validateGradient(gradient);
  const combinedWarnings: readonly ParseWarning[] = [...parserWarnings, ...validation.warnings];

  if (!validation.valid) {
    const errors: readonly ParseError[] = [...validation.errors];
    return {
      ok: false,
      errors,
      warnings: combinedWarnings,
    };
  }

  return {
    ok: true,
    gradient,
    warnings: combinedWarnings,
  };
}

export function parseGradientFunctionCall(
  call: ExtractedFunctionCall,
  generateId?: ParseIdGenerator,
): ParseGradientResult {
  const descriptor = Object.hasOwn(GRADIENT_FUNCTIONS, call.token.lowerName)
    ? GRADIENT_FUNCTIONS[call.token.lowerName]
    : undefined;

  if (descriptor === undefined) {
    if (UNSUPPORTED_IMAGE_OR_GRADIENT_FUNCTIONS.has(call.token.lowerName)) {
      return fail(
        createError(
          'UNSUPPORTED_SYNTAX',
          `CSS function "${call.token.name}()" is not supported.`,
          call.span,
        ),
      );
    }
    return fail(
      createError(
        'INVALID_VALUE',
        `Unknown CSS gradient function "${call.token.name}()". Expected linear-gradient, radial-gradient, conic-gradient, or their repeating-* variants.`,
        call.span,
      ),
    );
  }

  if (call.args.length === 0) {
    return fail(
      createError('SYNTAX_ERROR', `Empty arguments in "${call.token.name}()".`, call.span),
    );
  }

  const { segments, commaSpans } = splitTopLevelByComma(call.args);
  const idAllocator = createIdAllocator(generateId);

  if (descriptor.kind === 'linear') {
    const prelude = parseLinearPrelude(segments[0], call.span);
    if (prelude.kind === 'error') {
      return fail(prelude.error);
    }
    const hasPrelude = prelude.kind === 'parsed';
    const stopSegments = hasPrelude ? segments.slice(1) : segments;
    const stopCommaSpans = hasPrelude ? commaSpans.slice(1) : commaSpans;

    if (stopSegments.length === 0) {
      return fail(
        createError(
          'SYNTAX_ERROR',
          `Missing color stops after direction prelude in "${call.token.name}()".`,
          call.span,
        ),
      );
    }

    const gradIdRes = idAllocator.allocate('gradient', call.span);
    if (!gradIdRes.ok) {
      return fail(gradIdRes.error);
    }

    const stopsRes = parseLinearStops(stopSegments, stopCommaSpans, call.span, idAllocator);
    if (!stopsRes.ok) {
      return fail(stopsRes.error, stopsRes.warnings);
    }

    const gradient = createLinearGradient({
      id: gradIdRes.id,
      repeating: descriptor.repeating,
      ...(hasPrelude ? { direction: prelude.direction } : {}),
      stops: stopsRes.stops,
    });

    return finalizeWithCoreValidation(gradient, stopsRes.warnings);
  }

  if (descriptor.kind === 'radial') {
    const prelude = parseRadialPrelude(segments[0], call.span);
    if (prelude.kind === 'error') {
      return fail(prelude.error);
    }
    const hasPrelude = prelude.kind === 'parsed';
    const stopSegments = hasPrelude ? segments.slice(1) : segments;
    const stopCommaSpans = hasPrelude ? commaSpans.slice(1) : commaSpans;

    if (stopSegments.length === 0) {
      return fail(
        createError(
          'SYNTAX_ERROR',
          `Missing color stops after radial prelude in "${call.token.name}()".`,
          call.span,
        ),
      );
    }

    const gradIdRes = idAllocator.allocate('gradient', call.span);
    if (!gradIdRes.ok) {
      return fail(gradIdRes.error);
    }

    const stopsRes = parseRadialStops(stopSegments, stopCommaSpans, call.span, idAllocator);
    if (!stopsRes.ok) {
      return fail(stopsRes.error, stopsRes.warnings);
    }

    const baseInput = {
      id: gradIdRes.id,
      repeating: descriptor.repeating,
      ...(hasPrelude && prelude.position !== undefined ? { position: prelude.position } : {}),
      stops: stopsRes.stops,
    };

    const gradient =
      hasPrelude && prelude.shape === 'circle'
        ? createRadialGradient({
            ...baseInput,
            shape: 'circle',
            ...(prelude.size !== undefined && prelude.size.kind !== 'radii'
              ? { size: prelude.size }
              : {}),
          })
        : hasPrelude && prelude.shape === 'ellipse'
          ? createRadialGradient({
              ...baseInput,
              shape: 'ellipse',
              ...(prelude.size !== undefined && prelude.size.kind !== 'length'
                ? { size: prelude.size }
                : {}),
            })
          : createRadialGradient({
              ...baseInput,
              ...(hasPrelude && prelude.size !== undefined ? { size: prelude.size } : {}),
            });

    return finalizeWithCoreValidation(gradient, stopsRes.warnings);
  }

  // Conic gradient
  const prelude = parseConicPrelude(segments[0], call.span);
  if (prelude.kind === 'error') {
    return fail(prelude.error);
  }
  const hasPrelude = prelude.kind === 'parsed';
  const stopSegments = hasPrelude ? segments.slice(1) : segments;
  const stopCommaSpans = hasPrelude ? commaSpans.slice(1) : commaSpans;

  if (stopSegments.length === 0) {
    return fail(
      createError(
        'SYNTAX_ERROR',
        `Missing color stops after conic prelude in "${call.token.name}()".`,
        call.span,
      ),
    );
  }

  const gradIdRes = idAllocator.allocate('gradient', call.span);
  if (!gradIdRes.ok) {
    return fail(gradIdRes.error);
  }

  const stopsRes = parseConicStops(stopSegments, stopCommaSpans, call.span, idAllocator);
  if (!stopsRes.ok) {
    return fail(stopsRes.error, stopsRes.warnings);
  }

  const gradient = createConicGradient({
    id: gradIdRes.id,
    repeating: descriptor.repeating,
    ...(hasPrelude && prelude.angle !== undefined ? { angle: prelude.angle } : {}),
    ...(hasPrelude && prelude.position !== undefined ? { position: prelude.position } : {}),
    stops: stopsRes.stops,
  });

  return finalizeWithCoreValidation(gradient, stopsRes.warnings);
}
