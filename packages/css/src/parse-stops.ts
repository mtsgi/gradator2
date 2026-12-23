import {
  createColorHint,
  createColorStop,
  type AnglePercentage,
  type Color,
  type ConicGradientStop,
  type GradientKind,
  type GradientStop,
  type LengthPercentage,
  type LinearGradientStop,
  type RadialGradientStop,
  type StopPosition,
} from '@gradator/core';
import { parseColorAt, UNSUPPORTED_CSS_VALUE_FUNCTIONS } from './parse-color.ts';
import { parseAnglePercentageAt, parseLengthPercentageAt } from './parse-position.ts';
import type {
  GradientParseError,
  GradientParseWarning,
  ParseIdContext,
  ParseIdGenerator,
  ParseIdKind,
  ParseSourceSpan,
} from './parse-result.ts';
import {
  extractFunctionCall,
  spanOfToken,
  spanOfTokens,
  type SignificantToken,
} from './parse-tokenizer.ts';

export interface IdAllocator {
  allocate(
    kind: ParseIdKind,
    span: ParseSourceSpan,
    stopIndex?: number,
  ):
    | { readonly ok: true; readonly id: string }
    | { readonly ok: false; readonly error: GradientParseError };
}

export function defaultIdGenerator(context: ParseIdContext): string {
  switch (context.kind) {
    case 'gradient':
      return 'gradient-1';
    case 'stop':
      return `stop-${context.index + 1}`;
    case 'hint':
      return `hint-${context.index + 1}`;
  }
}

export function formatThrownValue(caught: unknown): string {
  try {
    if (caught instanceof Error) {
      const message: unknown = caught.message;
      if (typeof message === 'string' && message.length > 0) {
        return message;
      }
      const name: unknown = caught.name;
      if (typeof name === 'string' && name.length > 0) {
        return name;
      }
    }
    if (typeof caught === 'string') {
      return caught;
    }
    if (typeof caught === 'number' || typeof caught === 'boolean' || typeof caught === 'bigint') {
      return `${caught}`;
    }
    if (caught === null) {
      return 'null';
    }
    if (caught === undefined) {
      return 'undefined';
    }
    if (typeof caught === 'symbol') {
      return caught.description === undefined ? 'Symbol()' : `Symbol(${caught.description})`;
    }
    if (typeof caught === 'object') {
      const maybeMessage = (caught as { readonly message?: unknown }).message;
      if (typeof maybeMessage === 'string' && maybeMessage.length > 0) {
        return maybeMessage;
      }
      return 'non-Error object';
    }
    return typeof caught;
  } catch {
    return 'unprintable thrown value';
  }
}

export function createIdAllocator(customGenerator?: ParseIdGenerator): IdAllocator {
  const generator: ParseIdGenerator = customGenerator ?? defaultIdGenerator;
  const seenStopIds = new Set<string>();
  let stopSeq = 0;
  let hintSeq = 0;

  return {
    allocate(kind, span, stopIndex) {
      let index = 0;
      if (kind === 'stop') {
        index = stopSeq;
        stopSeq += 1;
      } else if (kind === 'hint') {
        index = hintSeq;
        hintSeq += 1;
      }

      const context: ParseIdContext =
        stopIndex === undefined ? { kind, index } : { kind, index, stopIndex };

      let rawId: unknown;
      try {
        rawId = generator(context);
      } catch (caught: unknown) {
        const reason = formatThrownValue(caught);
        return {
          ok: false,
          error: {
            severity: 'error',
            code: 'ID_GENERATION_FAILED',
            message: `Custom generateId threw an error for ${kind} (index ${index}): ${reason}`,
            span,
            path: kind === 'gradient' ? 'id' : `stops[${stopIndex ?? index}].id`,
          },
        };
      }

      if (typeof rawId !== 'string' || rawId.trim().length === 0) {
        return {
          ok: false,
          error: {
            severity: 'error',
            code: 'INVALID_GENERATED_ID',
            message: `Generated ID for ${kind} (index ${index}) must be a non-empty string.`,
            span,
            path: kind === 'gradient' ? 'id' : `stops[${stopIndex ?? index}].id`,
          },
        };
      }

      if (kind !== 'gradient') {
        if (seenStopIds.has(rawId)) {
          return {
            ok: false,
            error: {
              severity: 'error',
              code: 'DUPLICATE_GENERATED_ID',
              message: `Duplicate generated stop ID "${rawId}".`,
              span,
              path: `stops[${stopIndex ?? index}].id`,
            },
          };
        }
        seenStopIds.add(rawId);
      }

      return { ok: true, id: rawId };
    },
  };
}

export type ParseStopsResult<TStop> =
  | {
      readonly ok: true;
      readonly stops: readonly TStop[];
      readonly warnings: readonly GradientParseWarning[];
    }
  | {
      readonly ok: false;
      readonly error: GradientParseError;
      readonly warnings: readonly GradientParseWarning[];
    };

function cloneColor(color: Color): Color {
  return { ...color };
}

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

function parseStopPositionForKind(
  kind: GradientKind,
  tokens: readonly SignificantToken[],
  index: number,
  fallbackSpan: ParseSourceSpan,
):
  | {
      readonly ok: true;
      readonly value: StopPosition;
      readonly nextIndex: number;
      readonly span: ParseSourceSpan;
    }
  | { readonly ok: false; readonly error: GradientParseError } {
  if (kind === 'conic') {
    return parseAnglePercentageAt(tokens, index, fallbackSpan);
  }
  return parseLengthPercentageAt(tokens, index, fallbackSpan);
}

function startsWithPositionLikeToken(token: SignificantToken): boolean {
  return token.kind === 'number' || token.kind === 'percentage' || token.kind === 'dimension';
}

function parseStopListGeneric<TPosition extends StopPosition>(
  kind: GradientKind,
  segments: readonly (readonly SignificantToken[])[],
  commaSpans: readonly ParseSourceSpan[],
  fallbackSpan: ParseSourceSpan,
  idAllocator: IdAllocator,
): ParseStopsResult<GradientStop<TPosition>> {
  const warnings: GradientParseWarning[] = [];
  const stops: GradientStop<TPosition>[] = [];
  let colorStopCount = 0;
  let lastWasHint = false;

  if (segments.length === 0) {
    return {
      ok: false,
      error: createError('SYNTAX_ERROR', 'Gradient requires color stops.', fallbackSpan),
      warnings,
    };
  }

  for (let segIdx = 0; segIdx < segments.length; segIdx += 1) {
    const seg = segments[segIdx];
    if (seg.length === 0) {
      const errSpan = commaSpans[Math.min(segIdx, commaSpans.length - 1)] ?? fallbackSpan;
      return {
        ok: false,
        error: createError('SYNTAX_ERROR', 'Empty color stop argument.', errSpan),
        warnings,
      };
    }

    const segSpan = spanOfTokens(seg, fallbackSpan);
    const first = seg[0];

    // Detect unsupported value functions (e.g. calc(), var()) at stop/hint start
    if (first.kind === 'function' && UNSUPPORTED_CSS_VALUE_FUNCTIONS.has(first.lowerName)) {
      const call = extractFunctionCall(seg, 0);
      return {
        ok: false,
        error: createError(
          'UNSUPPORTED_SYNTAX',
          `CSS function "${first.name}()" is not supported in color stops.`,
          call === null ? spanOfToken(first) : call.span,
        ),
        warnings,
      };
    }

    // Color Hint candidate (starts with a numeric / percentage / dimension token)
    if (startsWithPositionLikeToken(first)) {
      if (seg.length > 1) {
        return {
          ok: false,
          error: createError(
            'SYNTAX_ERROR',
            'Invalid color stop syntax: color must precede stop position.',
            segSpan,
          ),
          warnings,
        };
      }

      const posRes = parseStopPositionForKind(kind, seg, 0, segSpan);
      if (!posRes.ok) {
        return { ok: false, error: posRes.error, warnings };
      }

      if (colorStopCount === 0 || lastWasHint || segIdx === segments.length - 1) {
        return {
          ok: false,
          error: createError(
            'INVALID_VALUE',
            'Color transition hint must be placed strictly between two color stops.',
            segSpan,
          ),
          warnings,
        };
      }

      const idRes = idAllocator.allocate('hint', segSpan, stops.length);
      if (!idRes.ok) {
        return { ok: false, error: idRes.error, warnings };
      }

      stops.push(createColorHint({ id: idRes.id, position: posRes.value as TPosition }));
      lastWasHint = true;
      continue;
    }

    // Color Stop: <color> [<position> [<position>]?]?
    const colorRes = parseColorAt(seg, 0, segSpan);
    if (!colorRes.ok) {
      return { ok: false, error: colorRes.error, warnings };
    }
    warnings.push(...colorRes.warnings);

    const afterColorIndex = colorRes.nextIndex;
    if (afterColorIndex === seg.length) {
      const idRes = idAllocator.allocate('stop', segSpan, stops.length);
      if (!idRes.ok) {
        return { ok: false, error: idRes.error, warnings };
      }
      stops.push(createColorStop({ id: idRes.id, color: colorRes.color }));
      colorStopCount += 1;
      lastWasHint = false;
      continue;
    }

    // First position
    const pos1Res = parseStopPositionForKind(kind, seg, afterColorIndex, segSpan);
    if (!pos1Res.ok) {
      return { ok: false, error: pos1Res.error, warnings };
    }

    if (pos1Res.nextIndex === seg.length) {
      const idRes = idAllocator.allocate('stop', segSpan, stops.length);
      if (!idRes.ok) {
        return { ok: false, error: idRes.error, warnings };
      }
      stops.push(
        createColorStop({
          id: idRes.id,
          color: colorRes.color,
          position: pos1Res.value as TPosition,
        }),
      );
      colorStopCount += 1;
      lastWasHint = false;
      continue;
    }

    // Double-position color stop: <color> <pos1> <pos2> (Q2: expand into 2 independent ColorStops)
    const pos2Res = parseStopPositionForKind(kind, seg, pos1Res.nextIndex, segSpan);
    if (!pos2Res.ok) {
      return { ok: false, error: pos2Res.error, warnings };
    }

    if (pos2Res.nextIndex !== seg.length) {
      return {
        ok: false,
        error: createError(
          'SYNTAX_ERROR',
          'Unexpected extra token after double-position color stop.',
          spanOfTokens(seg.slice(pos2Res.nextIndex), segSpan),
        ),
        warnings,
      };
    }

    const id1Res = idAllocator.allocate('stop', segSpan, stops.length);
    if (!id1Res.ok) {
      return { ok: false, error: id1Res.error, warnings };
    }
    stops.push(
      createColorStop({
        id: id1Res.id,
        color: colorRes.color,
        position: pos1Res.value as TPosition,
      }),
    );

    const id2Res = idAllocator.allocate('stop', segSpan, stops.length);
    if (!id2Res.ok) {
      return { ok: false, error: id2Res.error, warnings };
    }
    stops.push(
      createColorStop({
        id: id2Res.id,
        color: cloneColor(colorRes.color),
        position: pos2Res.value as TPosition,
      }),
    );

    colorStopCount += 2;
    lastWasHint = false;
  }

  // CSS Images 4 allows a single color stop (0 or 1 position), which is valid CSS
  // but unsupported by `@gradator/core`'s >=2 color stop model constraint.
  if (colorStopCount === 1) {
    return {
      ok: false,
      error: createError(
        'UNSUPPORTED_SYNTAX',
        'Single color stop gradients without double-position syntax are not supported by the current Core model (at least 2 color stops are required).',
        fallbackSpan,
      ),
      warnings,
    };
  }

  if (colorStopCount === 0) {
    return {
      ok: false,
      error: createError('INVALID_VALUE', 'Gradient requires color stops.', fallbackSpan),
      warnings,
    };
  }

  return {
    ok: true,
    stops,
    warnings,
  };
}

export function parseLinearStops(
  segments: readonly (readonly SignificantToken[])[],
  commaSpans: readonly ParseSourceSpan[],
  fallbackSpan: ParseSourceSpan,
  idAllocator: IdAllocator,
): ParseStopsResult<LinearGradientStop> {
  return parseStopListGeneric<LengthPercentage>(
    'linear',
    segments,
    commaSpans,
    fallbackSpan,
    idAllocator,
  );
}

export function parseRadialStops(
  segments: readonly (readonly SignificantToken[])[],
  commaSpans: readonly ParseSourceSpan[],
  fallbackSpan: ParseSourceSpan,
  idAllocator: IdAllocator,
): ParseStopsResult<RadialGradientStop> {
  return parseStopListGeneric<LengthPercentage>(
    'radial',
    segments,
    commaSpans,
    fallbackSpan,
    idAllocator,
  );
}

export function parseConicStops(
  segments: readonly (readonly SignificantToken[])[],
  commaSpans: readonly ParseSourceSpan[],
  fallbackSpan: ParseSourceSpan,
  idAllocator: IdAllocator,
): ParseStopsResult<ConicGradientStop> {
  return parseStopListGeneric<AnglePercentage>(
    'conic',
    segments,
    commaSpans,
    fallbackSpan,
    idAllocator,
  );
}
