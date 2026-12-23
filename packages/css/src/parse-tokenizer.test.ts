import { describe, expect, it } from 'vite-plus/test';
import {
  extractFunctionCall,
  MAX_PARSE_INPUT_LENGTH,
  MAX_PARSE_NESTING_DEPTH,
  MAX_PARSE_TOKEN_COUNT,
  splitTopLevelByComma,
  stripTrivia,
  tokenizeCss,
} from './parse-tokenizer.ts';

describe('tokenizeCss', () => {
  it('tokenizes identifiers, functions, hashes, numbers, percentages, dimensions, comments, and punctuation with accurate spans', () => {
    const source = 'linear-gradient(/*dir*/ 135deg, #ff00aa 0%, rgb(255, 0, 128) 1e-2rem)';
    const res = tokenizeCss(source);
    expect(res.ok).toBe(true);
    if (!res.ok) {
      throw new Error('Expected tokenization to succeed.');
    }

    const sig = stripTrivia(res.tokens);
    expect(sig.map((t) => t.kind)).toEqual([
      'function',
      'dimension',
      'comma',
      'hash',
      'percentage',
      'comma',
      'function',
      'number',
      'comma',
      'number',
      'comma',
      'number',
      'rparen',
      'dimension',
      'rparen',
    ]);

    expect(sig[0]).toMatchObject({ kind: 'function', name: 'linear-gradient', start: 0, end: 16 });
    expect(sig[1]).toMatchObject({ kind: 'dimension', value: 135, unit: 'deg', lowerUnit: 'deg' });
    expect(sig[3]).toMatchObject({ kind: 'hash', value: 'ff00aa' });
    expect(sig[4]).toMatchObject({ kind: 'percentage', value: 0 });
    expect(sig[13]).toMatchObject({
      kind: 'dimension',
      value: 0.01,
      unit: 'rem',
      lowerUnit: 'rem',
    });

    const call = extractFunctionCall(sig, 0);
    expect(call).not.toBeNull();
    expect(call?.span).toEqual({ start: 0, end: source.length });

    const split = splitTopLevelByComma(call?.args ?? []);
    expect(split.segments).toHaveLength(3);
    expect(split.segments[0]).toHaveLength(1);
    expect(split.segments[1]).toHaveLength(2);
    // Nested rgb(255, 0, 128) commas must NOT split top-level gradient arguments
    expect(split.segments[2].map((t) => t.kind)).toEqual([
      'function',
      'number',
      'comma',
      'number',
      'comma',
      'number',
      'rparen',
      'dimension',
    ]);
  });

  it('distinguishes scientific notation from em units and normalizes -0 to 0', () => {
    const res = tokenizeCss('10em 1e2px 1.5E-2rem .5turn +0deg -0% 1e');
    expect(res.ok).toBe(true);
    if (!res.ok) {
      throw new Error('Expected tokenization to succeed.');
    }
    const sig = stripTrivia(res.tokens);
    expect(sig).toHaveLength(7);
    expect(sig[0]).toMatchObject({ kind: 'dimension', value: 10, lowerUnit: 'em' });
    expect(sig[1]).toMatchObject({ kind: 'dimension', value: 100, lowerUnit: 'px' });
    expect(sig[2]).toMatchObject({ kind: 'dimension', value: 0.015, lowerUnit: 'rem' });
    expect(sig[3]).toMatchObject({ kind: 'dimension', value: 0.5, lowerUnit: 'turn' });
    expect(sig[4]).toMatchObject({ kind: 'dimension', value: 0, lowerUnit: 'deg' });
    expect(sig[5]).toMatchObject({ kind: 'percentage', value: 0 });
    expect(Object.is((sig[5] as { value: number }).value, 0)).toBe(true);
    expect(sig[6]).toMatchObject({ kind: 'dimension', value: 1, lowerUnit: 'e' });
  });

  it('treats CSS comments as token boundaries without merging adjacent tokens', () => {
    const res = tokenizeCss('red/*c*/0% linear/*c*/-gradient(red, blue)');
    expect(res.ok).toBe(true);
    if (!res.ok) {
      throw new Error('Expected tokenization to succeed.');
    }
    const sig = stripTrivia(res.tokens);
    expect(sig[0]).toMatchObject({ kind: 'ident', lowerValue: 'red' });
    expect(sig[1]).toMatchObject({ kind: 'percentage', value: 0 });
    expect(sig[2]).toMatchObject({ kind: 'ident', lowerValue: 'linear' });
    expect(sig[3]).toMatchObject({ kind: 'function', lowerName: '-gradient' });
  });

  function expectTokenizeError(source: string) {
    const res = tokenizeCss(source);
    if (res.ok) {
      throw new Error(`Expected tokenization to fail for "${source.slice(0, 60)}".`);
    }
    return res.errors;
  }

  it('rejects non-finite numeric literals safely', () => {
    const errors = expectTokenizeError('1e400px');
    expect(errors[0]?.code).toBe('INVALID_VALUE');
    expect(errors[0]?.span).toEqual({ start: 0, end: 5 });
  });

  it('rejects unterminated comments, unclosed functions, and stray closing parentheses', () => {
    const commentErrors = expectTokenizeError('linear-gradient(/* oops');
    expect(commentErrors[0]?.code).toBe('SYNTAX_ERROR');

    const unclosedErrors = expectTokenizeError('linear-gradient(red, blue');
    expect(unclosedErrors[0]?.code).toBe('SYNTAX_ERROR');
    expect(unclosedErrors[0]?.span).toEqual({ start: 0, end: 16 });

    const extraCloseErrors = expectTokenizeError('linear-gradient(red, blue))');
    expect(extraCloseErrors[0]?.code).toBe('SYNTAX_ERROR');
    expect(extraCloseErrors[0]?.span).toEqual({ start: 26, end: 27 });
  });

  it('rejects CSS escape sequences and non-ASCII identifiers instead of misinterpreting them', () => {
    expect(expectTokenizeError('linear-\\67 radient(red, blue)')[0]?.code).toBe(
      'UNSUPPORTED_SYNTAX',
    );
    expect(expectTokenizeError('red\\\nblue')[0]?.code).toBe('SYNTAX_ERROR');
    expect(expectTokenizeError('赤')[0]?.code).toBe('UNSUPPORTED_SYNTAX');
  });

  it('enforces input length, token count, and nesting depth limits safely', () => {
    expect(expectTokenizeError('a'.repeat(MAX_PARSE_INPUT_LENGTH + 1))[0]?.code).toBe(
      'INPUT_LIMIT_EXCEEDED',
    );

    const deep = '('.repeat(MAX_PARSE_NESTING_DEPTH + 1) + ')'.repeat(MAX_PARSE_NESTING_DEPTH + 1);
    expect(expectTokenizeError(deep)[0]?.code).toBe('INPUT_LIMIT_EXCEEDED');

    expect(expectTokenizeError(','.repeat(MAX_PARSE_TOKEN_COUNT + 1))[0]?.code).toBe(
      'INPUT_LIMIT_EXCEEDED',
    );
  });
});
