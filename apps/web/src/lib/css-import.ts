import { isColorHint, isColorStop, type Gradient, type GradientStop } from '@gradator/core';
import {
  formatGradientFunctionName,
  isGradientParseError,
  parseDeclaration,
  parseGradient,
  serializeGradient,
  type ParseError,
  type ParseSourceSpan,
  type ParseWarning,
} from '@gradator/css';

export type CssImportMode = 'auto' | 'function' | 'declaration';

export interface FormattedCssSpan {
  readonly line: number;
  readonly column: number;
  readonly start: number;
  readonly end: number;
  readonly lineText: string;
  readonly highlightStart: number;
  readonly highlightEnd: number;
}

export interface CssImportDiagnostic {
  readonly severity: 'error' | 'warning';
  readonly code: string;
  readonly message: string;
  readonly path?: string;
  readonly location: FormattedCssSpan | null;
}

export interface CssImportMetadata {
  readonly functionName: string;
  readonly kind: Gradient['kind'];
  readonly repeating: boolean;
  readonly colorStopCount: number;
  readonly colorHintCount: number;
  readonly property: string | null;
  readonly important: boolean;
  readonly hasDiscardedDeclarationMeta: boolean;
}

export type CssImportAnalysisResult =
  | {
      readonly status: 'empty';
      readonly source: string;
      readonly mode: CssImportMode;
    }
  | {
      readonly status: 'ok';
      readonly source: string;
      readonly mode: CssImportMode;
      readonly resolvedAs: 'function' | 'declaration';
      readonly gradient: Gradient;
      readonly previewCss: string | null;
      readonly previewFallbackReason: string | null;
      readonly metadata: CssImportMetadata;
      readonly warnings: readonly CssImportDiagnostic[];
      readonly suggestedName: string;
    }
  | {
      readonly status: 'error';
      readonly source: string;
      readonly mode: CssImportMode;
      readonly resolvedAs: 'function' | 'declaration';
      readonly errors: readonly CssImportDiagnostic[];
      readonly warnings: readonly CssImportDiagnostic[];
    };

/**
 * Strips leading ASCII whitespace and CSS block comments (`/* ... *\/`) strictly
 * for mode auto-detection without modifying the original string passed to `@gradator/css`.
 */
function stripLeadingTriviaForDetection(source: string): string {
  let idx = 0;
  const len = source.length;
  while (idx < len) {
    const ch = source.charCodeAt(idx);
    // space, tab, LF, CR, FF
    if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 12) {
      idx += 1;
      continue;
    }
    if (ch === 47 && idx + 1 < len && source.charCodeAt(idx + 1) === 42) {
      const endComment = source.indexOf('*/', idx + 2);
      if (endComment === -1) {
        return source.slice(idx);
      }
      idx = endComment + 2;
      continue;
    }
    break;
  }
  return source.slice(idx);
}

function detectParserKind(source: string): 'function' | 'declaration' {
  const head = stripLeadingTriviaForDetection(source);
  if (head.includes('{') || head.includes('}')) {
    return 'declaration';
  }
  // CSS property name (standard, vendor-prefixed, or --custom) followed by optional spaces/comments and `:`
  if (/^[a-zA-Z_-][a-zA-Z0-9_-]*\s*:/.test(head)) {
    return 'declaration';
  }
  return 'function';
}

export function formatSpanLocation(
  source: string,
  span: ParseSourceSpan | undefined,
): FormattedCssSpan | null {
  if (!span) {
    return null;
  }
  const safeStart = Math.max(0, Math.min(span.start, source.length));
  const safeEnd = Math.max(safeStart, Math.min(span.end, source.length));

  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < safeStart; i += 1) {
    if (source.charCodeAt(i) === 10) {
      line += 1;
      lineStart = i + 1;
    }
  }
  let lineEnd = source.indexOf('\n', lineStart);
  if (lineEnd === -1) {
    lineEnd = source.length;
  }
  const rawLine = source.slice(lineStart, lineEnd).replace(/\r$/, '');
  const column = safeStart - lineStart + 1;
  const highlightStart = Math.min(safeStart - lineStart, rawLine.length);
  const highlightEnd = Math.min(Math.max(highlightStart + 1, safeEnd - lineStart), rawLine.length);

  return {
    line,
    column,
    start: safeStart,
    end: safeEnd,
    lineText: rawLine,
    highlightStart,
    highlightEnd,
  };
}

function toErrorDiagnostic(source: string, err: ParseError): CssImportDiagnostic {
  const span = isGradientParseError(err) ? err.span : undefined;
  return {
    severity: 'error',
    code: err.code,
    message: err.message,
    ...(err.path === undefined ? {} : { path: err.path }),
    location: formatSpanLocation(source, span),
  };
}

function toWarningDiagnostic(source: string, warn: ParseWarning): CssImportDiagnostic {
  const span = 'span' in warn ? warn.span : undefined;
  return {
    severity: 'warning',
    code: warn.code,
    message: warn.message,
    ...(warn.path === undefined ? {} : { path: warn.path }),
    location: formatSpanLocation(source, span),
  };
}

function buildSuggestedName(gradient: Gradient): string {
  const kindLabel =
    gradient.kind === 'linear' ? 'Linear' : gradient.kind === 'radial' ? 'Radial' : 'Conic';
  return gradient.repeating ? `Imported Repeating ${kindLabel}` : `Imported ${kindLabel}`;
}

export function analyzeCssGradientInput(
  source: string,
  mode: CssImportMode = 'auto',
): CssImportAnalysisResult {
  if (source.trim().length === 0) {
    return { status: 'empty', source, mode };
  }

  const resolvedAs: 'function' | 'declaration' = mode === 'auto' ? detectParserKind(source) : mode;

  if (resolvedAs === 'declaration') {
    const parsed = parseDeclaration(source);
    if (!parsed.ok) {
      return {
        status: 'error',
        source,
        mode,
        resolvedAs,
        errors: parsed.errors.map((err) => toErrorDiagnostic(source, err)),
        warnings: parsed.warnings.map((warn) => toWarningDiagnostic(source, warn)),
      };
    }

    const serialized = serializeGradient(parsed.gradient);
    const allStops: readonly GradientStop[] = parsed.gradient.stops;
    const colorStopCount = allStops.filter(isColorStop).length;
    const colorHintCount = allStops.filter(isColorHint).length;

    return {
      status: 'ok',
      source,
      mode,
      resolvedAs,
      gradient: parsed.gradient,
      previewCss: serialized.ok ? serialized.css : null,
      previewFallbackReason: serialized.ok
        ? null
        : (serialized.errors[0]?.message ?? 'プレビュー CSS の生成に失敗しました。'),
      metadata: {
        functionName: formatGradientFunctionName(parsed.gradient.kind, parsed.gradient.repeating),
        kind: parsed.gradient.kind,
        repeating: parsed.gradient.repeating,
        colorStopCount,
        colorHintCount,
        property: parsed.property,
        important: parsed.important,
        hasDiscardedDeclarationMeta: parsed.property !== 'background-image' || parsed.important,
      },
      warnings: parsed.warnings.map((warn) => toWarningDiagnostic(source, warn)),
      suggestedName: buildSuggestedName(parsed.gradient),
    };
  }

  const parsed = parseGradient(source);
  if (!parsed.ok) {
    return {
      status: 'error',
      source,
      mode,
      resolvedAs,
      errors: parsed.errors.map((err) => toErrorDiagnostic(source, err)),
      warnings: parsed.warnings.map((warn) => toWarningDiagnostic(source, warn)),
    };
  }

  const serialized = serializeGradient(parsed.gradient);
  const allStops: readonly GradientStop[] = parsed.gradient.stops;
  const colorStopCount = allStops.filter(isColorStop).length;
  const colorHintCount = allStops.filter(isColorHint).length;

  return {
    status: 'ok',
    source,
    mode,
    resolvedAs,
    gradient: parsed.gradient,
    previewCss: serialized.ok ? serialized.css : null,
    previewFallbackReason: serialized.ok
      ? null
      : (serialized.errors[0]?.message ?? 'プレビュー CSS の生成に失敗しました。'),
    metadata: {
      functionName: formatGradientFunctionName(parsed.gradient.kind, parsed.gradient.repeating),
      kind: parsed.gradient.kind,
      repeating: parsed.gradient.repeating,
      colorStopCount,
      colorHintCount,
      property: null,
      important: false,
      hasDiscardedDeclarationMeta: false,
    },
    warnings: parsed.warnings.map((warn) => toWarningDiagnostic(source, warn)),
    suggestedName: buildSuggestedName(parsed.gradient),
  };
}
