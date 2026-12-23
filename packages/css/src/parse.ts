import { parseGradientFunctionCall } from './parse-gradient-internal.ts';
import type {
  GradientParseError,
  ParseDeclarationResult,
  ParseGradientResult,
  ParseIdGenerator,
  ParseOptions,
  ParseSourceSpan,
} from './parse-result.ts';
import { formatThrownValue } from './parse-stops.ts';
import {
  extractFunctionCall,
  spanOfToken,
  spanOfTokens,
  stripTrivia,
  tokenizeCss,
  type SignificantToken,
} from './parse-tokenizer.ts';
import { isCustomCssPropertyName, isValidCssPropertyName } from './property-name.ts';

const GRADIENT_FUNCTION_NAME_SET: ReadonlySet<string> = new Set<string>([
  'linear-gradient',
  'repeating-linear-gradient',
  'radial-gradient',
  'repeating-radial-gradient',
  'conic-gradient',
  'repeating-conic-gradient',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatUnknown(value: unknown): string {
  try {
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
  } catch {
    return 'object';
  }
}

function createError(
  code: GradientParseError['code'],
  message: string,
  span?: ParseSourceSpan,
  path?: string,
): GradientParseError {
  return {
    severity: 'error',
    code,
    message,
    ...(span === undefined ? {} : { span }),
    ...(path === undefined ? {} : { path }),
  };
}

function resolveParseOptions(options: unknown): {
  readonly generateId?: ParseIdGenerator;
  readonly errors: readonly GradientParseError[];
} {
  if (options === undefined) {
    return { errors: [] };
  }

  let recordCheck: boolean;
  try {
    recordCheck = isRecord(options);
  } catch (caught: unknown) {
    return {
      errors: [
        createError(
          'INVALID_PARSE_OPTION',
          `Failed to inspect parse options: ${formatThrownValue(caught)}`,
          undefined,
          'options',
        ),
      ],
    };
  }

  if (!recordCheck) {
    return {
      errors: [
        createError(
          'INVALID_PARSE_OPTION',
          `Parse options must be a plain object (received ${formatUnknown(options)}).`,
          undefined,
          'options',
        ),
      ],
    };
  }

  let rawGenerateId: unknown;
  try {
    rawGenerateId = (options as Record<string, unknown>).generateId;
  } catch (caught: unknown) {
    return {
      errors: [
        createError(
          'INVALID_PARSE_OPTION',
          `Failed to read options.generateId: ${formatThrownValue(caught)}`,
          undefined,
          'options.generateId',
        ),
      ],
    };
  }

  if (rawGenerateId !== undefined && typeof rawGenerateId !== 'function') {
    return {
      errors: [
        createError(
          'INVALID_PARSE_OPTION',
          `Invalid generateId option (received ${formatUnknown(rawGenerateId)}). Expected a function.`,
          undefined,
          'options.generateId',
        ),
      ],
    };
  }

  return {
    ...(rawGenerateId === undefined ? {} : { generateId: rawGenerateId as ParseIdGenerator }),
    errors: [],
  };
}

function hasTopLevelTokenKind(
  tokens: readonly SignificantToken[],
  kind: SignificantToken['kind'],
): boolean {
  let depth = 0;
  for (const token of tokens) {
    if (token.kind === 'function' || token.kind === 'lparen') {
      depth += 1;
      continue;
    }
    if (token.kind === 'rparen') {
      depth -= 1;
      continue;
    }
    if (depth === 0 && token.kind === kind) {
      return true;
    }
  }
  return false;
}

function containsTopLevelGradientFunction(tokens: readonly SignificantToken[]): boolean {
  let depth = 0;
  for (const token of tokens) {
    if (
      depth === 0 &&
      token.kind === 'function' &&
      GRADIENT_FUNCTION_NAME_SET.has(token.lowerName)
    ) {
      return true;
    }
    if (token.kind === 'function' || token.kind === 'lparen') {
      depth += 1;
    } else if (token.kind === 'rparen') {
      depth -= 1;
    }
  }
  return false;
}

function parseSingleGradientValueTokens(
  tokens: readonly SignificantToken[],
  fallbackSpan: ParseSourceSpan,
  generateId: ParseIdGenerator | undefined,
  context: 'gradient' | 'declaration',
): ParseGradientResult {
  if (tokens.length === 0) {
    return {
      ok: false,
      errors: [
        createError(
          context === 'gradient' ? 'INVALID_PARSE_INPUT' : 'SYNTAX_ERROR',
          context === 'gradient'
            ? 'CSS gradient source is empty.'
            : 'Missing CSS gradient value after ":".',
          fallbackSpan,
        ),
      ],
      warnings: [],
    };
  }

  const first = tokens[0];

  if (first.kind !== 'function') {
    if (context === 'gradient' && hasTopLevelTokenKind(tokens, 'colon')) {
      return {
        ok: false,
        errors: [
          createError(
            'SYNTAX_ERROR',
            'Expected a CSS gradient function, not a CSS declaration. Use parseDeclaration() for "property: value" inputs.',
            spanOfTokens(tokens, fallbackSpan),
          ),
        ],
        warnings: [],
      };
    }

    if (containsTopLevelGradientFunction(tokens)) {
      return {
        ok: false,
        errors: [
          createError(
            'UNSUPPORTED_SYNTAX',
            'Composite CSS background values (additional values alongside a gradient) are not supported.',
            spanOfTokens(tokens, fallbackSpan),
          ),
        ],
        warnings: [],
      };
    }

    return {
      ok: false,
      errors: [
        createError(
          'SYNTAX_ERROR',
          'Expected a CSS gradient function (linear-gradient, radial-gradient, conic-gradient, or repeating-*).',
          spanOfToken(first),
        ),
      ],
      warnings: [],
    };
  }

  const call = extractFunctionCall(tokens, 0);
  if (call === null) {
    return {
      ok: false,
      errors: [
        createError('SYNTAX_ERROR', `Unclosed function "${first.name}()".`, spanOfToken(first)),
      ],
      warnings: [],
    };
  }

  const trailing = tokens.slice(call.endIndex + 1);
  if (trailing.length > 0) {
    const trailFirst = trailing[0];
    const trailSpan = spanOfTokens(trailing, call.span);

    if (trailFirst.kind === 'comma') {
      return {
        ok: false,
        errors: [
          createError(
            'UNSUPPORTED_SYNTAX',
            'Multiple comma-separated gradient/image layers are not supported.',
            trailSpan,
          ),
        ],
        warnings: [],
      };
    }

    if (context === 'gradient' && (trailFirst.kind === 'semicolon' || trailFirst.kind === 'bang')) {
      return {
        ok: false,
        errors: [
          createError(
            'SYNTAX_ERROR',
            'Unexpected trailing declaration token in parseGradient(). Use parseDeclaration() for CSS declarations with ";" or "!important".',
            trailSpan,
          ),
        ],
        warnings: [],
      };
    }

    if (
      trailFirst.kind === 'ident' ||
      trailFirst.kind === 'hash' ||
      trailFirst.kind === 'number' ||
      trailFirst.kind === 'percentage' ||
      trailFirst.kind === 'dimension' ||
      trailFirst.kind === 'slash' ||
      trailFirst.kind === 'function'
    ) {
      return {
        ok: false,
        errors: [
          createError(
            'UNSUPPORTED_SYNTAX',
            'Composite CSS values (trailing keywords, sizes, positions, or colors after a gradient) are not supported.',
            trailSpan,
          ),
        ],
        warnings: [],
      };
    }

    return {
      ok: false,
      errors: [
        createError(
          'SYNTAX_ERROR',
          'Unexpected trailing tokens after gradient function.',
          trailSpan,
        ),
      ],
      warnings: [],
    };
  }

  return parseGradientFunctionCall(call, generateId);
}

export function parseGradient(source: string, options?: ParseOptions): ParseGradientResult {
  const resolvedOptions = resolveParseOptions(options);
  const preErrors: GradientParseError[] = [];

  if (typeof source !== 'string') {
    preErrors.push(
      createError(
        'INVALID_PARSE_INPUT',
        `CSS gradient source must be a string (received ${formatUnknown(source)}).`,
      ),
    );
  }

  if (resolvedOptions.errors.length > 0) {
    preErrors.push(...resolvedOptions.errors);
  }

  if (preErrors.length > 0) {
    return { ok: false, errors: preErrors, warnings: [] };
  }

  const tokenized = tokenizeCss(source);
  if (!tokenized.ok) {
    return { ok: false, errors: tokenized.errors, warnings: [] };
  }

  const significant = stripTrivia(tokenized.tokens);
  const fullSpan: ParseSourceSpan = { start: 0, end: source.length };
  if (significant.length === 0) {
    return {
      ok: false,
      errors: [createError('INVALID_PARSE_INPUT', 'CSS gradient source is empty.', fullSpan)],
      warnings: [],
    };
  }

  return parseSingleGradientValueTokens(
    significant,
    fullSpan,
    resolvedOptions.generateId,
    'gradient',
  );
}

export function parseDeclaration(source: string, options?: ParseOptions): ParseDeclarationResult {
  const resolvedOptions = resolveParseOptions(options);
  const preErrors: GradientParseError[] = [];

  if (typeof source !== 'string') {
    preErrors.push(
      createError(
        'INVALID_PARSE_INPUT',
        `CSS declaration source must be a string (received ${formatUnknown(source)}).`,
      ),
    );
  }

  if (resolvedOptions.errors.length > 0) {
    preErrors.push(...resolvedOptions.errors);
  }

  if (preErrors.length > 0) {
    return { ok: false, errors: preErrors, warnings: [] };
  }

  const tokenized = tokenizeCss(source);
  if (!tokenized.ok) {
    return { ok: false, errors: tokenized.errors, warnings: [] };
  }

  const significant = stripTrivia(tokenized.tokens);
  const fullSpan: ParseSourceSpan = { start: 0, end: source.length };
  if (significant.length === 0) {
    return {
      ok: false,
      errors: [createError('INVALID_PARSE_INPUT', 'CSS declaration source is empty.', fullSpan)],
      warnings: [],
    };
  }

  // Reject stylesheet-like rulesets (`selector { ... }`) cleanly
  for (const token of significant) {
    if (token.kind === 'delim' && (token.value === '{' || token.value === '}')) {
      return {
        ok: false,
        errors: [
          createError(
            'UNSUPPORTED_SYNTAX',
            'CSS rulesets and full stylesheets are not supported. Provide a single CSS declaration.',
            spanOfToken(token),
          ),
        ],
        warnings: [],
      };
    }
  }

  const propToken = significant[0];
  if (propToken.kind === 'function') {
    return {
      ok: false,
      errors: [
        createError(
          'SYNTAX_ERROR',
          'Expected a CSS declaration ("property: gradient"), not a bare gradient function. Use parseGradient() instead.',
          spanOfToken(propToken),
        ),
      ],
      warnings: [],
    };
  }

  if (propToken.kind !== 'ident') {
    return {
      ok: false,
      errors: [
        createError(
          'SYNTAX_ERROR',
          'Expected a CSS property name at the start of the declaration.',
          spanOfToken(propToken),
        ),
      ],
      warnings: [],
    };
  }

  const rawProperty: string = propToken.value;
  if (!isValidCssPropertyName(rawProperty as unknown)) {
    return {
      ok: false,
      errors: [
        createError(
          'INVALID_VALUE',
          `Invalid CSS property name "${rawProperty}". Expected a safe ASCII CSS property name or custom property (--*).`,
          spanOfToken(propToken),
        ),
      ],
      warnings: [],
    };
  }

  const property = isCustomCssPropertyName(rawProperty) ? rawProperty : propToken.lowerValue;

  const colonToken = significant[1];
  if (colonToken === undefined || colonToken.kind !== 'colon') {
    return {
      ok: false,
      errors: [
        createError(
          'SYNTAX_ERROR',
          `Expected ":" after CSS property "${propToken.value}".`,
          colonToken === undefined ? spanOfToken(propToken) : spanOfToken(colonToken),
        ),
      ],
      warnings: [],
    };
  }

  let valueTokens: readonly SignificantToken[] = significant.slice(2);

  // Check top-level semicolons: allow at most one trailing semicolon
  let firstTopSemicolon = -1;
  let depth = 0;
  for (let i = 0; i < valueTokens.length; i += 1) {
    const token = valueTokens[i];
    if (token.kind === 'function' || token.kind === 'lparen') {
      depth += 1;
      continue;
    }
    if (token.kind === 'rparen') {
      depth -= 1;
      continue;
    }
    if (depth === 0 && token.kind === 'semicolon') {
      firstTopSemicolon = i;
      break;
    }
  }

  if (firstTopSemicolon !== -1) {
    if (firstTopSemicolon !== valueTokens.length - 1) {
      const afterSemi = valueTokens.slice(firstTopSemicolon + 1);
      const afterSpan = spanOfTokens(afterSemi, fullSpan);
      if (hasTopLevelTokenKind(afterSemi, 'colon')) {
        return {
          ok: false,
          errors: [
            createError(
              'UNSUPPORTED_SYNTAX',
              'Multiple CSS declarations are not supported. Provide a single declaration.',
              afterSpan,
            ),
          ],
          warnings: [],
        };
      }
      return {
        ok: false,
        errors: [
          createError('SYNTAX_ERROR', 'Unexpected tokens after ";" in CSS declaration.', afterSpan),
        ],
        warnings: [],
      };
    }
    valueTokens = valueTokens.slice(0, firstTopSemicolon);
  }

  // Check optional trailing `!important`
  let important = false;
  let firstTopBang = -1;
  depth = 0;
  for (let i = 0; i < valueTokens.length; i += 1) {
    const token = valueTokens[i];
    if (token.kind === 'function' || token.kind === 'lparen') {
      depth += 1;
      continue;
    }
    if (token.kind === 'rparen') {
      depth -= 1;
      continue;
    }
    if (depth === 0 && token.kind === 'bang') {
      firstTopBang = i;
      break;
    }
  }

  if (firstTopBang !== -1) {
    const bangTail = valueTokens.slice(firstTopBang);
    if (
      bangTail.length === 2 &&
      bangTail[1].kind === 'ident' &&
      bangTail[1].lowerValue === 'important'
    ) {
      important = true;
      valueTokens = valueTokens.slice(0, firstTopBang);
    } else {
      return {
        ok: false,
        errors: [
          createError(
            'SYNTAX_ERROR',
            'Invalid declaration priority syntax. Only trailing "!important" is supported.',
            spanOfTokens(bangTail, fullSpan),
          ),
        ],
        warnings: [],
      };
    }
  }

  const parsed = parseSingleGradientValueTokens(
    valueTokens,
    spanOfToken(colonToken),
    resolvedOptions.generateId,
    'declaration',
  );

  if (!parsed.ok) {
    return {
      ok: false,
      errors: parsed.errors,
      warnings: parsed.warnings,
    };
  }

  return {
    ok: true,
    property,
    gradient: parsed.gradient,
    important,
    warnings: parsed.warnings,
  };
}
