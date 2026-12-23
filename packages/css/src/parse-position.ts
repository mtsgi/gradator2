import {
  angle,
  gradientPosition,
  horizontalEdgeOffset,
  horizontalKeyword,
  isAngleUnit,
  isLengthUnit,
  length,
  percentage,
  positionValue,
  verticalEdgeOffset,
  verticalKeyword,
  type Angle,
  type AnglePercentage,
  type GradientPosition,
  type HorizontalPosition,
  type HorizontalPositionEdge,
  type HorizontalPositionKeyword,
  type Length,
  type LengthPercentage,
  type VerticalPosition,
  type VerticalPositionEdge,
  type VerticalPositionKeyword,
} from '@gradator/core';
import { UNSUPPORTED_CSS_VALUE_FUNCTIONS } from './parse-color.ts';
import type { GradientParseError, ParseSourceSpan } from './parse-result.ts';
import {
  extractFunctionCall,
  spanOfToken,
  spanOfTokens,
  type SignificantToken,
} from './parse-tokenizer.ts';

/**
 * Valid CSS Values Level 4 length units that are outside `@gradator/core`'s
 * supported `LENGTH_UNITS` subset, so they are reported as `UNSUPPORTED_SYNTAX`
 * rather than `INVALID_VALUE`.
 */
export const UNSUPPORTED_CSS_LENGTH_UNITS: ReadonlySet<string> = new Set<string>([
  'ch',
  'ex',
  'cap',
  'ic',
  'lh',
  'rlh',
  'q',
  'vi',
  'vb',
  'svw',
  'svh',
  'svi',
  'svb',
  'svmin',
  'svmax',
  'lvw',
  'lvh',
  'lvi',
  'lvb',
  'lvmin',
  'lvmax',
  'dvw',
  'dvh',
  'dvi',
  'dvb',
  'dvmin',
  'dvmax',
  'cqw',
  'cqh',
  'cqi',
  'cqb',
  'cqmin',
  'cqmax',
]);

export type ParseUnitValueResult<T> =
  | {
      readonly ok: true;
      readonly value: T;
      readonly nextIndex: number;
      readonly span: ParseSourceSpan;
    }
  | {
      readonly ok: false;
      readonly error: GradientParseError;
    };

export type ParsePositionResult =
  | {
      readonly ok: true;
      readonly position: GradientPosition;
    }
  | {
      readonly ok: false;
      readonly error: GradientParseError;
    };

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

function checkUnsupportedValueFunction(
  tokens: readonly SignificantToken[],
  index: number,
  expectedLabel: string,
): GradientParseError | null {
  const token = tokens[index];
  if (token === undefined || token.kind !== 'function') {
    return null;
  }
  const call = extractFunctionCall(tokens, index);
  const span = call === null ? spanOfToken(token) : call.span;
  if (UNSUPPORTED_CSS_VALUE_FUNCTIONS.has(token.lowerName)) {
    return createError(
      'UNSUPPORTED_SYNTAX',
      `CSS function "${token.name}()" is not supported for ${expectedLabel}.`,
      span,
    );
  }
  return createError(
    'INVALID_VALUE',
    `Unexpected function "${token.name}()" where ${expectedLabel} was expected.`,
    span,
  );
}

export function parseAngleAt(
  tokens: readonly SignificantToken[],
  index: number,
  fallbackSpan: ParseSourceSpan,
): ParseUnitValueResult<Angle> {
  const token = tokens[index];
  if (token === undefined) {
    return {
      ok: false,
      error: createError('SYNTAX_ERROR', 'Expected a CSS <angle>.', fallbackSpan),
    };
  }

  const fnError = checkUnsupportedValueFunction(tokens, index, '<angle>');
  if (fnError !== null) {
    return { ok: false, error: fnError };
  }

  const span = spanOfToken(token);
  if (token.kind === 'dimension') {
    if (isAngleUnit(token.lowerUnit)) {
      return {
        ok: true,
        value: angle(token.value, token.lowerUnit),
        nextIndex: index + 1,
        span,
      };
    }
    return {
      ok: false,
      error: createError(
        'INVALID_VALUE',
        `Invalid angle unit "${token.unit}". Expected deg, rad, grad, or turn.`,
        span,
      ),
    };
  }

  if (token.kind === 'number') {
    if (token.value === 0) {
      // CSS Images 4 allows unitless 0 in linear and conic <angle> contexts; equivalent to 0deg.
      return {
        ok: true,
        value: angle(0, 'deg'),
        nextIndex: index + 1,
        span,
      };
    }
    return {
      ok: false,
      error: createError(
        'INVALID_VALUE',
        `Angle "${token.raw}" requires a unit (deg, rad, grad, or turn). Only 0 may omit the unit.`,
        span,
      ),
    };
  }

  return {
    ok: false,
    error: createError('INVALID_VALUE', 'Expected a CSS <angle>.', span),
  };
}

export function parseAnglePercentageAt(
  tokens: readonly SignificantToken[],
  index: number,
  fallbackSpan: ParseSourceSpan,
): ParseUnitValueResult<AnglePercentage> {
  const token = tokens[index];
  if (token === undefined) {
    return {
      ok: false,
      error: createError('SYNTAX_ERROR', 'Expected a CSS <angle-percentage>.', fallbackSpan),
    };
  }
  if (token.kind === 'percentage') {
    return {
      ok: true,
      value: percentage(token.value),
      nextIndex: index + 1,
      span: spanOfToken(token),
    };
  }
  return parseAngleAt(tokens, index, fallbackSpan);
}

export function parseLengthAt(
  tokens: readonly SignificantToken[],
  index: number,
  fallbackSpan: ParseSourceSpan,
): ParseUnitValueResult<Length> {
  const token = tokens[index];
  if (token === undefined) {
    return {
      ok: false,
      error: createError('SYNTAX_ERROR', 'Expected a CSS <length>.', fallbackSpan),
    };
  }

  const fnError = checkUnsupportedValueFunction(tokens, index, '<length>');
  if (fnError !== null) {
    return { ok: false, error: fnError };
  }

  const span = spanOfToken(token);
  if (token.kind === 'dimension') {
    if (isLengthUnit(token.lowerUnit)) {
      return {
        ok: true,
        value: length(token.value, token.lowerUnit),
        nextIndex: index + 1,
        span,
      };
    }
    if (UNSUPPORTED_CSS_LENGTH_UNITS.has(token.lowerUnit)) {
      return {
        ok: false,
        error: createError(
          'UNSUPPORTED_SYNTAX',
          `CSS length unit "${token.unit}" is not supported by the current Core model.`,
          span,
        ),
      };
    }
    return {
      ok: false,
      error: createError('INVALID_VALUE', `Invalid length unit "${token.unit}".`, span),
    };
  }

  if (token.kind === 'number') {
    if (token.value === 0) {
      // CSS Values 4 allows unitless 0 for <length>; equivalent to 0px.
      return {
        ok: true,
        value: length(0, 'px'),
        nextIndex: index + 1,
        span,
      };
    }
    return {
      ok: false,
      error: createError(
        'INVALID_VALUE',
        `Length "${token.raw}" requires a unit. Only 0 may omit the unit.`,
        span,
      ),
    };
  }

  return {
    ok: false,
    error: createError('INVALID_VALUE', 'Expected a CSS <length>.', span),
  };
}

export function parseLengthPercentageAt(
  tokens: readonly SignificantToken[],
  index: number,
  fallbackSpan: ParseSourceSpan,
): ParseUnitValueResult<LengthPercentage> {
  const token = tokens[index];
  if (token === undefined) {
    return {
      ok: false,
      error: createError('SYNTAX_ERROR', 'Expected a CSS <length-percentage>.', fallbackSpan),
    };
  }
  if (token.kind === 'percentage') {
    return {
      ok: true,
      value: percentage(token.value),
      nextIndex: index + 1,
      span: spanOfToken(token),
    };
  }
  return parseLengthAt(tokens, index, fallbackSpan);
}

type PositionKeyword = 'left' | 'center' | 'right' | 'top' | 'bottom';

type PositionComponent =
  | {
      readonly kind: 'keyword';
      readonly keyword: PositionKeyword;
      readonly span: ParseSourceSpan;
    }
  | {
      readonly kind: 'lp';
      readonly value: LengthPercentage;
      readonly span: ParseSourceSpan;
    };

function isPositionKeyword(value: string): value is PositionKeyword {
  return (
    value === 'left' ||
    value === 'center' ||
    value === 'right' ||
    value === 'top' ||
    value === 'bottom'
  );
}

function isHorizontalEdge(value: PositionKeyword): value is HorizontalPositionEdge {
  return value === 'left' || value === 'right';
}

function isVerticalEdge(value: PositionKeyword): value is VerticalPositionEdge {
  return value === 'top' || value === 'bottom';
}

function isHorizontalKeyword(value: PositionKeyword): value is HorizontalPositionKeyword {
  return value === 'left' || value === 'center' || value === 'right';
}

function isVerticalKeyword(value: PositionKeyword): value is VerticalPositionKeyword {
  return value === 'top' || value === 'center' || value === 'bottom';
}

/**
 * Parses a CSS Values Level 4 `<position>` value (1-value, 2-value, or 4-value syntax only).
 * Three-value `<bg-position>` syntax is intentionally rejected per CSS Values 4 §4.2.
 */
export function parseGradientPositionTokens(
  tokens: readonly SignificantToken[],
  fallbackSpan: ParseSourceSpan,
): ParsePositionResult {
  if (tokens.length === 0) {
    return {
      ok: false,
      error: createError('SYNTAX_ERROR', 'Expected a CSS <position> after "at".', fallbackSpan),
    };
  }

  const components: PositionComponent[] = [];
  let i = 0;

  while (i < tokens.length) {
    const token = tokens[i];
    if (token.kind === 'ident') {
      if (isPositionKeyword(token.lowerValue)) {
        components.push({
          kind: 'keyword',
          keyword: token.lowerValue,
          span: spanOfToken(token),
        });
        i += 1;
        continue;
      }
      return {
        ok: false,
        error: createError(
          'INVALID_VALUE',
          `Invalid <position> keyword "${token.value}".`,
          spanOfToken(token),
        ),
      };
    }

    const lpRes = parseLengthPercentageAt(tokens, i, fallbackSpan);
    if (!lpRes.ok) {
      return { ok: false, error: lpRes.error };
    }
    components.push({
      kind: 'lp',
      value: lpRes.value,
      span: lpRes.span,
    });
    i = lpRes.nextIndex;
  }

  const fullSpan = spanOfTokens(tokens, fallbackSpan);

  // 1-value syntax
  if (components.length === 1) {
    const first = components[0];
    if (first.kind === 'lp') {
      return {
        ok: true,
        position: gradientPosition(positionValue(first.value), verticalKeyword('center')),
      };
    }
    if (isHorizontalKeyword(first.keyword)) {
      return {
        ok: true,
        position: gradientPosition(horizontalKeyword(first.keyword), verticalKeyword('center')),
      };
    }
    return {
      ok: true,
      position: gradientPosition(horizontalKeyword('center'), verticalKeyword(first.keyword)),
    };
  }

  // 2-value syntax
  if (components.length === 2) {
    const [first, second] = components;

    if (first.kind === 'keyword' && second.kind === 'keyword') {
      const k1 = first.keyword;
      const k2 = second.keyword;
      if (isHorizontalKeyword(k1) && isVerticalKeyword(k2)) {
        return {
          ok: true,
          position: gradientPosition(horizontalKeyword(k1), verticalKeyword(k2)),
        };
      }
      if (isVerticalKeyword(k1) && isHorizontalKeyword(k2)) {
        return {
          ok: true,
          position: gradientPosition(horizontalKeyword(k2), verticalKeyword(k1)),
        };
      }
      return {
        ok: false,
        error: createError(
          'INVALID_VALUE',
          `Invalid <position> keyword combination "${k1} ${k2}".`,
          fullSpan,
        ),
      };
    }

    // When at least one component is <length-percentage>, first MUST be X-axis and second MUST be Y-axis.
    let x: HorizontalPosition;
    if (first.kind === 'lp') {
      x = positionValue(first.value);
    } else if (isHorizontalKeyword(first.keyword)) {
      x = horizontalKeyword(first.keyword);
    } else {
      return {
        ok: false,
        error: createError(
          'INVALID_VALUE',
          `Invalid 2-value <position>: "${first.keyword}" cannot be followed by a <length-percentage>. Use 4-value syntax instead.`,
          fullSpan,
        ),
      };
    }

    let y: VerticalPosition;
    if (second.kind === 'lp') {
      y = positionValue(second.value);
    } else if (isVerticalKeyword(second.keyword)) {
      y = verticalKeyword(second.keyword);
    } else {
      return {
        ok: false,
        error: createError(
          'INVALID_VALUE',
          `Invalid 2-value <position>: horizontal keyword "${second.keyword}" cannot appear in the vertical slot after a <length-percentage>.`,
          fullSpan,
        ),
      };
    }

    return {
      ok: true,
      position: gradientPosition(x, y),
    };
  }

  // 3-value syntax is invalid in CSS Values 4 <position> (only allowed in background-position).
  if (components.length === 3) {
    return {
      ok: false,
      error: createError(
        'INVALID_VALUE',
        'Three-value position syntax is not valid for CSS Values 4 <position> in gradients. Use 1-, 2-, or 4-value syntax.',
        fullSpan,
      ),
    };
  }

  // 4-value syntax: [ left | right ] <lp> [ top | bottom ] <lp> (either axis order)
  if (components.length === 4) {
    const [c0, c1, c2, c3] = components;
    if (c0.kind !== 'keyword' || c1.kind !== 'lp' || c2.kind !== 'keyword' || c3.kind !== 'lp') {
      return {
        ok: false,
        error: createError(
          'INVALID_VALUE',
          'Invalid 4-value <position>. Expected two edge-offset pairs (e.g. "left 10px top 20%").',
          fullSpan,
        ),
      };
    }

    if (isHorizontalEdge(c0.keyword) && isVerticalEdge(c2.keyword)) {
      return {
        ok: true,
        position: gradientPosition(
          horizontalEdgeOffset(c0.keyword, c1.value),
          verticalEdgeOffset(c2.keyword, c3.value),
        ),
      };
    }

    if (isVerticalEdge(c0.keyword) && isHorizontalEdge(c2.keyword)) {
      return {
        ok: true,
        position: gradientPosition(
          horizontalEdgeOffset(c2.keyword, c3.value),
          verticalEdgeOffset(c0.keyword, c1.value),
        ),
      };
    }

    return {
      ok: false,
      error: createError(
        'INVALID_VALUE',
        `Invalid 4-value <position> edge pair "${c0.keyword}" and "${c2.keyword}". Expected one horizontal edge (left/right) and one vertical edge (top/bottom).`,
        fullSpan,
      ),
    };
  }

  return {
    ok: false,
    error: createError(
      'INVALID_VALUE',
      `Too many components in CSS <position> (expected 1, 2, or 4; found ${components.length}).`,
      fullSpan,
    ),
  };
}
