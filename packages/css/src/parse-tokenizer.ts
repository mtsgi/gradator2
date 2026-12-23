import type { GradientParseError, ParseSourceSpan } from './parse-result.ts';

export const MAX_PARSE_INPUT_LENGTH = 262_144;
export const MAX_PARSE_TOKEN_COUNT = 65_536;
export const MAX_PARSE_NESTING_DEPTH = 32;

interface TokenBase {
  readonly start: number;
  readonly end: number;
}

export interface WhitespaceToken extends TokenBase {
  readonly kind: 'whitespace';
}

export interface CommentToken extends TokenBase {
  readonly kind: 'comment';
}

export interface IdentToken extends TokenBase {
  readonly kind: 'ident';
  readonly value: string;
  readonly lowerValue: string;
}

export interface FunctionToken extends TokenBase {
  readonly kind: 'function';
  readonly name: string;
  readonly lowerName: string;
}

export interface HashToken extends TokenBase {
  readonly kind: 'hash';
  readonly value: string;
}

export interface NumberToken extends TokenBase {
  readonly kind: 'number';
  readonly value: number;
  readonly raw: string;
}

export interface PercentageToken extends TokenBase {
  readonly kind: 'percentage';
  readonly value: number;
  readonly raw: string;
}

export interface DimensionToken extends TokenBase {
  readonly kind: 'dimension';
  readonly value: number;
  readonly unit: string;
  readonly lowerUnit: string;
  readonly rawNumber: string;
}

export interface CommaToken extends TokenBase {
  readonly kind: 'comma';
}

export interface ColonToken extends TokenBase {
  readonly kind: 'colon';
}

export interface SemicolonToken extends TokenBase {
  readonly kind: 'semicolon';
}

export interface SlashToken extends TokenBase {
  readonly kind: 'slash';
}

export interface BangToken extends TokenBase {
  readonly kind: 'bang';
}

export interface LParenToken extends TokenBase {
  readonly kind: 'lparen';
}

export interface RParenToken extends TokenBase {
  readonly kind: 'rparen';
}

export interface StringToken extends TokenBase {
  readonly kind: 'string';
  readonly value: string;
}

export interface DelimToken extends TokenBase {
  readonly kind: 'delim';
  readonly value: string;
}

export type CssToken =
  | WhitespaceToken
  | CommentToken
  | IdentToken
  | FunctionToken
  | HashToken
  | NumberToken
  | PercentageToken
  | DimensionToken
  | CommaToken
  | ColonToken
  | SemicolonToken
  | SlashToken
  | BangToken
  | LParenToken
  | RParenToken
  | StringToken
  | DelimToken;

export type SignificantToken = Exclude<CssToken, WhitespaceToken | CommentToken>;

export type TokenizeResult =
  | {
      readonly ok: true;
      readonly tokens: readonly CssToken[];
    }
  | {
      readonly ok: false;
      readonly errors: readonly GradientParseError[];
    };

export interface ExtractedFunctionCall {
  readonly token: FunctionToken;
  readonly args: readonly SignificantToken[];
  readonly endIndex: number;
  readonly span: ParseSourceSpan;
}

export interface CommaSeparatedSegments {
  readonly segments: readonly (readonly SignificantToken[])[];
  readonly commaSpans: readonly ParseSourceSpan[];
}

function isWhitespaceCode(code: number): boolean {
  return (
    code === 0x20 || // space
    code === 0x09 || // tab
    code === 0x0a || // LF
    code === 0x0c || // FF
    code === 0x0d // CR
  );
}

function isNewlineCode(code: number): boolean {
  return code === 0x0a || code === 0x0c || code === 0x0d;
}

function isDigitCode(code: number): boolean {
  return code >= 0x30 && code <= 0x39;
}

function isAsciiLetterCode(code: number): boolean {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

function isAsciiIdentStartCode(code: number): boolean {
  return isAsciiLetterCode(code) || code === 0x5f; // '_'
}

function isAsciiIdentCode(code: number): boolean {
  return isAsciiIdentStartCode(code) || isDigitCode(code) || code === 0x2d; // '-'
}

function isNonAsciiCode(code: number): boolean {
  return code >= 0x80;
}

function isNumberStart(source: string, index: number): boolean {
  const len = source.length;
  if (index >= len) {
    return false;
  }
  const c0 = source.charCodeAt(index);
  if (isDigitCode(c0)) {
    return true;
  }
  if (c0 === 0x2e) {
    return index + 1 < len && isDigitCode(source.charCodeAt(index + 1));
  }
  if (c0 === 0x2b || c0 === 0x2d) {
    if (index + 1 >= len) {
      return false;
    }
    const c1 = source.charCodeAt(index + 1);
    if (isDigitCode(c1)) {
      return true;
    }
    return c1 === 0x2e && index + 2 < len && isDigitCode(source.charCodeAt(index + 2));
  }
  return false;
}

function startsIdentSequence(source: string, index: number): boolean {
  const len = source.length;
  if (index >= len) {
    return false;
  }
  const c0 = source.charCodeAt(index);
  if (isAsciiIdentStartCode(c0) || isNonAsciiCode(c0) || c0 === 0x5c) {
    return true;
  }
  if (c0 === 0x2d) {
    if (index + 1 >= len) {
      return false;
    }
    const c1 = source.charCodeAt(index + 1);
    return isAsciiIdentStartCode(c1) || c1 === 0x2d || isNonAsciiCode(c1) || c1 === 0x5c;
  }
  return false;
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

function fail(error: GradientParseError): TokenizeResult {
  return { ok: false, errors: [error] };
}

function consumeIdent(
  source: string,
  start: number,
):
  | { readonly ok: true; readonly value: string; readonly end: number }
  | { readonly ok: false; readonly error: GradientParseError } {
  const len = source.length;
  let i = start;

  while (i < len) {
    const code = source.charCodeAt(i);
    if (isAsciiIdentCode(code)) {
      i += 1;
      continue;
    }
    if (code === 0x5c) {
      if (i + 1 >= len || isNewlineCode(source.charCodeAt(i + 1))) {
        return {
          ok: false,
          error: createError('SYNTAX_ERROR', 'Invalid CSS escape sequence.', {
            start: i,
            end: Math.min(i + 2, len),
          }),
        };
      }
      return {
        ok: false,
        error: createError('UNSUPPORTED_SYNTAX', 'CSS escape sequences are not supported.', {
          start: i,
          end: Math.min(i + 2, len),
        }),
      };
    }
    if (isNonAsciiCode(code)) {
      return {
        ok: false,
        error: createError(
          'UNSUPPORTED_SYNTAX',
          `Non-ASCII identifier character "${source[i]}" is not supported.`,
          { start: i, end: i + 1 },
        ),
      };
    }
    break;
  }

  return { ok: true, value: source.slice(start, i), end: i };
}

function consumeNumber(
  source: string,
  start: number,
):
  | { readonly ok: true; readonly value: number; readonly raw: string; readonly end: number }
  | { readonly ok: false; readonly error: GradientParseError } {
  const len = source.length;
  let i = start;

  if (i < len && (source.charCodeAt(i) === 0x2b || source.charCodeAt(i) === 0x2d)) {
    i += 1;
  }
  while (i < len && isDigitCode(source.charCodeAt(i))) {
    i += 1;
  }
  if (i + 1 < len && source.charCodeAt(i) === 0x2e && isDigitCode(source.charCodeAt(i + 1))) {
    i += 2;
    while (i < len && isDigitCode(source.charCodeAt(i))) {
      i += 1;
    }
  }
  if (i < len && (source.charCodeAt(i) === 0x65 || source.charCodeAt(i) === 0x45)) {
    let expIndex = i + 1;
    if (
      expIndex < len &&
      (source.charCodeAt(expIndex) === 0x2b || source.charCodeAt(expIndex) === 0x2d)
    ) {
      expIndex += 1;
    }
    if (expIndex < len && isDigitCode(source.charCodeAt(expIndex))) {
      i = expIndex + 1;
      while (i < len && isDigitCode(source.charCodeAt(i))) {
        i += 1;
      }
    }
  }

  const raw = source.slice(start, i);
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return {
      ok: false,
      error: createError('INVALID_VALUE', `Numeric literal "${raw}" is not a finite number.`, {
        start,
        end: i,
      }),
    };
  }

  return {
    ok: true,
    value: parsed === 0 ? 0 : parsed,
    raw,
    end: i,
  };
}

export function tokenizeCss(source: string): TokenizeResult {
  if (source.length > MAX_PARSE_INPUT_LENGTH) {
    return fail(
      createError(
        'INPUT_LIMIT_EXCEEDED',
        `CSS input length (${source.length}) exceeds maximum supported length (${MAX_PARSE_INPUT_LENGTH}).`,
        { start: 0, end: source.length },
      ),
    );
  }

  const tokens: CssToken[] = [];
  const openSpanStack: ParseSourceSpan[] = [];
  const len = source.length;
  let i = 0;

  while (i < len) {
    if (tokens.length >= MAX_PARSE_TOKEN_COUNT) {
      return fail(
        createError(
          'INPUT_LIMIT_EXCEEDED',
          `Token count exceeds maximum supported limit (${MAX_PARSE_TOKEN_COUNT}).`,
          { start: i, end: len },
        ),
      );
    }

    const code = source.charCodeAt(i);

    if (isWhitespaceCode(code)) {
      const start = i;
      i += 1;
      while (i < len && isWhitespaceCode(source.charCodeAt(i))) {
        i += 1;
      }
      tokens.push({ kind: 'whitespace', start, end: i });
      continue;
    }

    if (code === 0x2f && i + 1 < len && source.charCodeAt(i + 1) === 0x2a) {
      const start = i;
      const closeIndex = source.indexOf('*/', i + 2);
      if (closeIndex === -1) {
        return fail(createError('SYNTAX_ERROR', 'Unterminated CSS comment.', { start, end: len }));
      }
      i = closeIndex + 2;
      tokens.push({ kind: 'comment', start, end: i });
      continue;
    }

    if (code === 0x2c) {
      tokens.push({ kind: 'comma', start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (code === 0x3a) {
      tokens.push({ kind: 'colon', start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (code === 0x3b) {
      tokens.push({ kind: 'semicolon', start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (code === 0x2f) {
      tokens.push({ kind: 'slash', start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (code === 0x21) {
      tokens.push({ kind: 'bang', start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (code === 0x28) {
      const span: ParseSourceSpan = { start: i, end: i + 1 };
      if (openSpanStack.length >= MAX_PARSE_NESTING_DEPTH) {
        return fail(
          createError(
            'INPUT_LIMIT_EXCEEDED',
            `Parenthesis nesting depth exceeds maximum supported limit (${MAX_PARSE_NESTING_DEPTH}).`,
            span,
          ),
        );
      }
      openSpanStack.push(span);
      tokens.push({ kind: 'lparen', start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (code === 0x29) {
      if (openSpanStack.length === 0) {
        return fail(
          createError('SYNTAX_ERROR', 'Unexpected closing parenthesis ")".', {
            start: i,
            end: i + 1,
          }),
        );
      }
      openSpanStack.pop();
      tokens.push({ kind: 'rparen', start: i, end: i + 1 });
      i += 1;
      continue;
    }

    if (code === 0x22 || code === 0x27) {
      const quote = code;
      const start = i;
      i += 1;
      let closed = false;
      while (i < len) {
        const ch = source.charCodeAt(i);
        if (ch === quote) {
          i += 1;
          closed = true;
          break;
        }
        if (isNewlineCode(ch)) {
          return fail(
            createError('SYNTAX_ERROR', 'Unterminated CSS string literal.', {
              start,
              end: i,
            }),
          );
        }
        if (ch === 0x5c) {
          if (i + 1 >= len) {
            return fail(
              createError('SYNTAX_ERROR', 'Unterminated CSS string literal.', {
                start,
                end: len,
              }),
            );
          }
          i += 2;
          continue;
        }
        i += 1;
      }
      if (!closed) {
        return fail(
          createError('SYNTAX_ERROR', 'Unterminated CSS string literal.', {
            start,
            end: len,
          }),
        );
      }
      tokens.push({ kind: 'string', value: source.slice(start + 1, i - 1), start, end: i });
      continue;
    }

    if (code === 0x23) {
      const start = i;
      const nameStart = i + 1;
      if (nameStart >= len) {
        return fail(
          createError('SYNTAX_ERROR', 'Expected hex digits after "#".', { start, end: len }),
        );
      }
      const nextCode = source.charCodeAt(nameStart);
      if (nextCode === 0x5c) {
        return fail(
          createError('UNSUPPORTED_SYNTAX', 'CSS escape sequences are not supported.', {
            start: nameStart,
            end: Math.min(nameStart + 2, len),
          }),
        );
      }
      if (isNonAsciiCode(nextCode)) {
        return fail(
          createError(
            'UNSUPPORTED_SYNTAX',
            `Non-ASCII character "${source[nameStart]}" in hash token is not supported.`,
            { start: nameStart, end: nameStart + 1 },
          ),
        );
      }
      if (!isAsciiIdentCode(nextCode)) {
        return fail(
          createError('SYNTAX_ERROR', 'Expected hex color digits after "#".', {
            start,
            end: nameStart,
          }),
        );
      }
      const consumed = consumeIdent(source, nameStart);
      if (!consumed.ok) {
        return fail(consumed.error);
      }
      i = consumed.end;
      tokens.push({ kind: 'hash', value: consumed.value, start, end: i });
      continue;
    }

    if (isNumberStart(source, i)) {
      const start = i;
      const num = consumeNumber(source, i);
      if (!num.ok) {
        return fail(num.error);
      }
      i = num.end;
      if (i < len && source.charCodeAt(i) === 0x25) {
        i += 1;
        tokens.push({ kind: 'percentage', value: num.value, raw: num.raw, start, end: i });
        continue;
      }
      if (startsIdentSequence(source, i)) {
        const unit = consumeIdent(source, i);
        if (!unit.ok) {
          return fail(unit.error);
        }
        i = unit.end;
        tokens.push({
          kind: 'dimension',
          value: num.value,
          unit: unit.value,
          lowerUnit: unit.value.toLowerCase(),
          rawNumber: num.raw,
          start,
          end: i,
        });
        continue;
      }
      tokens.push({ kind: 'number', value: num.value, raw: num.raw, start, end: i });
      continue;
    }

    if (startsIdentSequence(source, i)) {
      const start = i;
      const ident = consumeIdent(source, i);
      if (!ident.ok) {
        return fail(ident.error);
      }
      i = ident.end;
      if (i < len && source.charCodeAt(i) === 0x28) {
        const end = i + 1;
        const span: ParseSourceSpan = { start, end };
        if (openSpanStack.length >= MAX_PARSE_NESTING_DEPTH) {
          return fail(
            createError(
              'INPUT_LIMIT_EXCEEDED',
              `Function nesting depth exceeds maximum supported limit (${MAX_PARSE_NESTING_DEPTH}).`,
              span,
            ),
          );
        }
        openSpanStack.push(span);
        tokens.push({
          kind: 'function',
          name: ident.value,
          lowerName: ident.value.toLowerCase(),
          start,
          end,
        });
        i = end;
        continue;
      }
      tokens.push({
        kind: 'ident',
        value: ident.value,
        lowerValue: ident.value.toLowerCase(),
        start,
        end: i,
      });
      continue;
    }

    if (code === 0x5c) {
      if (i + 1 >= len || isNewlineCode(source.charCodeAt(i + 1))) {
        return fail(
          createError('SYNTAX_ERROR', 'Invalid CSS escape sequence.', {
            start: i,
            end: Math.min(i + 2, len),
          }),
        );
      }
      return fail(
        createError('UNSUPPORTED_SYNTAX', 'CSS escape sequences are not supported.', {
          start: i,
          end: Math.min(i + 2, len),
        }),
      );
    }

    tokens.push({ kind: 'delim', value: source[i], start: i, end: i + 1 });
    i += 1;
  }

  if (openSpanStack.length > 0) {
    const unclosedSpan = openSpanStack[openSpanStack.length - 1];
    return fail(
      createError('SYNTAX_ERROR', 'Unclosed function or parenthesis — missing ")".', unclosedSpan),
    );
  }

  return { ok: true, tokens };
}

export function stripTrivia(tokens: readonly CssToken[]): readonly SignificantToken[] {
  const result: SignificantToken[] = [];
  for (const token of tokens) {
    if (token.kind !== 'whitespace' && token.kind !== 'comment') {
      result.push(token);
    }
  }
  return result;
}

export function extractFunctionCall(
  tokens: readonly SignificantToken[],
  startIndex: number,
): ExtractedFunctionCall | null {
  const head = tokens[startIndex];
  if (head === undefined || head.kind !== 'function') {
    return null;
  }

  let depth = 1;
  const args: SignificantToken[] = [];

  for (let i = startIndex + 1; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.kind === 'function' || token.kind === 'lparen') {
      depth += 1;
      args.push(token);
      continue;
    }
    if (token.kind === 'rparen') {
      depth -= 1;
      if (depth === 0) {
        return {
          token: head,
          args,
          endIndex: i,
          span: { start: head.start, end: token.end },
        };
      }
      args.push(token);
      continue;
    }
    args.push(token);
  }

  return null;
}

export function splitTopLevelByComma(tokens: readonly SignificantToken[]): CommaSeparatedSegments {
  const segments: SignificantToken[][] = [];
  const commaSpans: ParseSourceSpan[] = [];
  let current: SignificantToken[] = [];
  let depth = 0;

  for (const token of tokens) {
    if (token.kind === 'function' || token.kind === 'lparen') {
      depth += 1;
      current.push(token);
      continue;
    }
    if (token.kind === 'rparen') {
      depth -= 1;
      current.push(token);
      continue;
    }
    if (token.kind === 'comma' && depth === 0) {
      segments.push(current);
      commaSpans.push({ start: token.start, end: token.end });
      current = [];
      continue;
    }
    current.push(token);
  }

  segments.push(current);
  return { segments, commaSpans };
}

export function spanOfToken(token: Pick<TokenBase, 'start' | 'end'>): ParseSourceSpan {
  return { start: token.start, end: token.end };
}

export function spanOfTokens(
  tokens: readonly Pick<TokenBase, 'start' | 'end'>[],
  fallback: ParseSourceSpan,
): ParseSourceSpan {
  if (tokens.length === 0) {
    return fallback;
  }
  return {
    start: tokens[0].start,
    end: tokens[tokens.length - 1].end,
  };
}
