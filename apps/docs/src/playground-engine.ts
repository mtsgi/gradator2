import {
  isValidGradient,
  normalizeGradient,
  validateGradient,
  type Gradient,
  type GradientValidationError,
  type GradientValidationWarning,
} from '@gradator/core';
import {
  isGradientParseError,
  isGradientParseWarning,
  isGradientSerializeSuccess,
  isParseDeclarationSuccess,
  isParseGradientSuccess,
  parseDeclaration,
  parseGradient,
  serializeDeclaration,
  serializeGradient,
  type CssColorFormat,
  type ParseError,
  type ParseSourceSpan,
  type ParseWarning,
} from '@gradator/css';

export type PlaygroundLocale = 'ja' | 'en';
export type PlaygroundParseMode = 'auto' | 'function' | 'declaration';

export interface PlaygroundDiagnostic {
  readonly severity: 'error' | 'warning';
  readonly source: 'parser' | 'core' | 'json' | 'serializer';
  readonly code: string;
  readonly message: string;
  readonly path?: string;
  readonly span?: ParseSourceSpan;
}

export interface PlaygroundSerializeSettings {
  readonly colorFormat: CssColorFormat;
  readonly precision: number | null;
  readonly asDeclaration: boolean;
  readonly property: string;
  readonly includeSemicolon: boolean;
  readonly applyNormalize: boolean;
  readonly sortStops: boolean;
}

export interface PlaygroundEvaluationResult {
  readonly ok: boolean;
  readonly modeUsed: 'function' | 'declaration' | 'json';
  readonly gradient: Gradient | null;
  readonly gradientJson: string;
  readonly previewCss: string | null;
  readonly outputCss: string | null;
  readonly declarationMeta: { readonly property: string; readonly important: boolean } | null;
  readonly errors: readonly PlaygroundDiagnostic[];
  readonly warnings: readonly PlaygroundDiagnostic[];
}

export interface PlaygroundSample {
  readonly id: string;
  readonly label: Readonly<Record<PlaygroundLocale, string>>;
  readonly description: Readonly<Record<PlaygroundLocale, string>>;
  readonly parseMode: PlaygroundParseMode;
  readonly css: string;
}

export const DEFAULT_PLAYGROUND_SETTINGS: PlaygroundSerializeSettings = {
  colorFormat: 'modern',
  precision: null,
  asDeclaration: false,
  property: 'background-image',
  includeSemicolon: true,
  applyNormalize: false,
  sortStops: false,
};

export const PLAYGROUND_SAMPLES: readonly PlaygroundSample[] = [
  {
    id: 'linear-brand',
    label: { ja: 'Linear（標準・角度指定）', en: 'Linear (angle + stops)' },
    description: {
      ja: '135deg の 3 色 linear-gradient',
      en: 'Three-stop linear-gradient at 135deg',
    },
    parseMode: 'function',
    css: 'linear-gradient(135deg, #38bdf8 0%, #818cf8 50%, #ec4899 100%)',
  },
  {
    id: 'radial-spotlight',
    label: { ja: 'Radial（楕円・中心位置指定）', en: 'Radial (ellipse + position)' },
    description: {
      ja: 'ellipse farthest-corner at 30% 25% の放射グラデーション',
      en: 'Radial spotlight using ellipse extent and explicit position',
    },
    parseMode: 'function',
    css: 'radial-gradient(ellipse farthest-corner at 30% 25%, rgb(129 140 248 / 0.95) 0%, rgb(23 25 30 / 0.95) 100%)',
  },
  {
    id: 'conic-spectrum',
    label: { ja: 'Conic（開始角・混在単位）', en: 'Conic (from angle + mixed units)' },
    description: {
      ja: 'from 45deg at 50% 50% と角度/% 混在 Stop',
      en: 'Conic wheel with starting angle and mixed angle/percentage stops',
    },
    parseMode: 'function',
    css: 'conic-gradient(from 45deg at 50% 50%, #38bdf8 0deg, #818cf8 45%, #ec4899 270deg, #38bdf8 1turn)',
  },
  {
    id: 'repeating-linear',
    label: { ja: 'Repeating Linear（縞模様）', en: 'Repeating Linear (stripes)' },
    description: {
      ja: 'ハードストップを使った px 単位の繰り返しストライプ',
      en: 'Repeating px-based stripes using hard color stops',
    },
    parseMode: 'function',
    css: 'repeating-linear-gradient(45deg, #6366f1 0px 14px, #23262c 14px 28px)',
  },
  {
    id: 'repeating-radial',
    label: { ja: 'Repeating Radial（同心円）', en: 'Repeating Radial (rings)' },
    description: {
      ja: 'repeating-radial-gradient による同心円パターン',
      en: 'Concentric repeating radial gradient rings',
    },
    parseMode: 'function',
    css: 'repeating-radial-gradient(circle at center, #38bdf8 0px 10px, #1c1f25 10px 22px)',
  },
  {
    id: 'repeating-conic',
    label: { ja: 'Repeating Conic（サンバースト）', en: 'Repeating Conic (sunburst)' },
    description: {
      ja: 'repeating-conic-gradient による 30deg 周期の放射パターン',
      en: '30-degree repeating conic sunburst pattern',
    },
    parseMode: 'function',
    css: 'repeating-conic-gradient(from 0deg at 50% 50%, #818cf8 0deg 15deg, #1c1f25 15deg 30deg)',
  },
  {
    id: 'css-declaration',
    label: { ja: 'CSS 宣言（!important 付き）', en: 'CSS Declaration (!important)' },
    description: {
      ja: 'parseDeclaration によるカスタムプロパティ宣言の解析',
      en: 'Parsing a CSS custom property declaration with !important',
    },
    parseMode: 'declaration',
    css: '--surface-accent: linear-gradient(90deg, #38bdf8 0%, 35%, hsl(320 80% 60%) 100%) !important;',
  },
  {
    id: 'warnings-demo',
    label: { ja: '警告デモ（クランプ・角度・順序）', en: 'Warnings (clamped / angle / order)' },
    description: {
      ja: '解析・生成は成功しつつ複数警告を返すケース',
      en: 'Valid gradient that emits parser and core warnings',
    },
    parseMode: 'function',
    css: 'linear-gradient(450deg, rgb(300 100 200) 80%, rgb(56 189 248 / 1.4) 20%)',
  },
  {
    id: 'unsupported-demo',
    label: {
      ja: '異常系デモ（未対応 oklch / 色補間）',
      en: 'Error (unsupported oklch / interpolation)',
    },
    description: {
      ja: '未対応構文を UNSUPPORTED_SYNTAX と位置 span 付きで拒否',
      en: 'Unsupported syntax rejected safely with UNSUPPORTED_SYNTAX and span',
    },
    parseMode: 'function',
    css: 'linear-gradient(in oklch, oklch(70% 0.15 240) 0%, #ec4899 100%)',
  },
];

function mapParseError(error: ParseError): PlaygroundDiagnostic {
  if (isGradientParseError(error)) {
    return {
      severity: 'error',
      source: 'parser',
      code: error.code,
      message: error.message,
      span: error.span,
    };
  }
  return mapCoreError(error);
}

function mapParseWarning(warning: ParseWarning): PlaygroundDiagnostic {
  if (isGradientParseWarning(warning)) {
    return {
      severity: 'warning',
      source: 'parser',
      code: warning.code,
      message: warning.message,
      span: warning.span,
    };
  }
  return mapCoreWarning(warning);
}

function mapCoreError(error: GradientValidationError): PlaygroundDiagnostic {
  return {
    severity: 'error',
    source: 'core',
    code: error.code,
    message: error.message,
    path: error.path,
  };
}

function mapCoreWarning(warning: GradientValidationWarning): PlaygroundDiagnostic {
  return {
    severity: 'warning',
    source: 'core',
    code: warning.code,
    message: warning.message,
    path: warning.path,
  };
}

export function looksLikeDeclaration(source: string): boolean {
  let index = 0;
  const length = source.length;

  while (index < length) {
    const ch = source[index];

    // Skip CSS block comments `/* ... */` (including unterminated comments)
    if (ch === '/' && source[index + 1] === '*') {
      const closeIndex = source.indexOf('*/', index + 2);
      if (closeIndex === -1) {
        return false;
      }
      index = closeIndex + 2;
      continue;
    }

    // Skip quoted string literals so `:` or `(` inside malformed strings do not misclassify input
    if (ch === '"' || ch === "'") {
      const quote = ch;
      index += 1;
      while (index < length) {
        const inner = source[index];
        if (inner === '\\') {
          index += 2;
          continue;
        }
        if (inner === quote || inner === '\n') {
          index += 1;
          break;
        }
        index += 1;
      }
      continue;
    }

    if (ch === ':') {
      return true;
    }
    if (ch === '(') {
      return false;
    }

    index += 1;
  }

  return false;
}

function serializeWithSettings(
  gradient: Gradient,
  settings: PlaygroundSerializeSettings,
  extraWarnings: readonly PlaygroundDiagnostic[],
): {
  readonly ok: boolean;
  readonly previewCss: string | null;
  readonly outputCss: string | null;
  readonly finalGradient: Gradient | null;
  readonly errors: readonly PlaygroundDiagnostic[];
  readonly warnings: readonly PlaygroundDiagnostic[];
} {
  const finalGradient = settings.applyNormalize
    ? normalizeGradient(gradient, { sortStops: settings.sortStops })
    : gradient;

  const previewResult = serializeGradient(finalGradient, {
    colorFormat: settings.colorFormat,
    precision: settings.precision,
  });

  const outputResult = settings.asDeclaration
    ? serializeDeclaration(finalGradient, {
        colorFormat: settings.colorFormat,
        precision: settings.precision,
        property: settings.property,
        includeSemicolon: settings.includeSemicolon,
      })
    : previewResult;

  const serializerErrors: PlaygroundDiagnostic[] = [];
  const seenErrorKeys = new Set<string>();
  const collectSerializeErrors = (result: typeof previewResult): void => {
    if (isGradientSerializeSuccess(result)) {
      return;
    }
    for (const err of result.errors) {
      const diag: PlaygroundDiagnostic = {
        severity: 'error',
        source: err.code === 'INVALID_SERIALIZE_OPTION' ? 'serializer' : 'core',
        code: err.code,
        message: err.message,
        path: 'path' in err ? err.path : undefined,
      };
      const key = `${diag.source}:${diag.code}:${diag.path ?? ''}:${diag.message}`;
      if (!seenErrorKeys.has(key)) {
        seenErrorKeys.add(key);
        serializerErrors.push(diag);
      }
    }
  };
  collectSerializeErrors(previewResult);
  collectSerializeErrors(outputResult);

  const warningList: PlaygroundDiagnostic[] = [...extraWarnings];
  const seenWarningKeys = new Set(
    warningList.map((w) => `${w.source}:${w.code}:${w.path ?? ''}:${w.message}`),
  );
  for (const w of [...previewResult.warnings, ...outputResult.warnings]) {
    const mapped = mapCoreWarning(w);
    const key = `${mapped.source}:${mapped.code}:${mapped.path ?? ''}:${mapped.message}`;
    if (!seenWarningKeys.has(key)) {
      seenWarningKeys.add(key);
      warningList.push(mapped);
    }
  }

  const ok = isGradientSerializeSuccess(previewResult) && isGradientSerializeSuccess(outputResult);
  if (!ok) {
    return {
      ok: false,
      previewCss: null,
      outputCss: null,
      finalGradient: null,
      errors: serializerErrors,
      warnings: warningList,
    };
  }

  return {
    ok: true,
    previewCss: previewResult.css,
    outputCss: outputResult.css,
    finalGradient,
    errors: [],
    warnings: warningList,
  };
}

export function evaluateCssInput(
  source: string,
  parseMode: PlaygroundParseMode,
  settings: PlaygroundSerializeSettings = DEFAULT_PLAYGROUND_SETTINGS,
): PlaygroundEvaluationResult {
  const effectiveMode: 'function' | 'declaration' =
    parseMode === 'auto' ? (looksLikeDeclaration(source) ? 'declaration' : 'function') : parseMode;

  if (effectiveMode === 'declaration') {
    const parsed = parseDeclaration(source);
    if (!isParseDeclarationSuccess(parsed)) {
      return {
        ok: false,
        modeUsed: 'declaration',
        gradient: null,
        gradientJson: '',
        previewCss: null,
        outputCss: null,
        declarationMeta: null,
        errors: parsed.errors.map(mapParseError),
        warnings: parsed.warnings.map(mapParseWarning),
      };
    }

    const parserWarnings = parsed.warnings.map(mapParseWarning);
    const serialized = serializeWithSettings(parsed.gradient, settings, parserWarnings);
    if (!serialized.ok || !serialized.finalGradient) {
      return {
        ok: false,
        modeUsed: 'declaration',
        gradient: null,
        gradientJson: '',
        previewCss: null,
        outputCss: null,
        declarationMeta: null,
        errors: serialized.errors,
        warnings: serialized.warnings,
      };
    }

    return {
      ok: true,
      modeUsed: 'declaration',
      gradient: serialized.finalGradient,
      gradientJson: JSON.stringify(serialized.finalGradient, null, 2),
      previewCss: serialized.previewCss,
      outputCss: serialized.outputCss,
      declarationMeta: {
        property: parsed.property,
        important: parsed.important,
      },
      errors: [],
      warnings: serialized.warnings,
    };
  }

  const parsed = parseGradient(source);
  if (!isParseGradientSuccess(parsed)) {
    return {
      ok: false,
      modeUsed: 'function',
      gradient: null,
      gradientJson: '',
      previewCss: null,
      outputCss: null,
      declarationMeta: null,
      errors: parsed.errors.map(mapParseError),
      warnings: parsed.warnings.map(mapParseWarning),
    };
  }

  const parserWarnings = parsed.warnings.map(mapParseWarning);
  const serialized = serializeWithSettings(parsed.gradient, settings, parserWarnings);
  if (!serialized.ok || !serialized.finalGradient) {
    return {
      ok: false,
      modeUsed: 'function',
      gradient: null,
      gradientJson: '',
      previewCss: null,
      outputCss: null,
      declarationMeta: null,
      errors: serialized.errors,
      warnings: serialized.warnings,
    };
  }

  return {
    ok: true,
    modeUsed: 'function',
    gradient: serialized.finalGradient,
    gradientJson: JSON.stringify(serialized.finalGradient, null, 2),
    previewCss: serialized.previewCss,
    outputCss: serialized.outputCss,
    declarationMeta: null,
    errors: [],
    warnings: serialized.warnings,
  };
}

export function evaluateJsonInput(
  jsonText: string,
  settings: PlaygroundSerializeSettings = DEFAULT_PLAYGROUND_SETTINGS,
): PlaygroundEvaluationResult {
  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(jsonText);
  } catch (caught: unknown) {
    const message = caught instanceof Error ? caught.message : 'Invalid JSON syntax';
    return {
      ok: false,
      modeUsed: 'json',
      gradient: null,
      gradientJson: jsonText,
      previewCss: null,
      outputCss: null,
      declarationMeta: null,
      errors: [
        {
          severity: 'error',
          source: 'json',
          code: 'JSON_SYNTAX_ERROR',
          message,
        },
      ],
      warnings: [],
    };
  }

  const validation = validateGradient(parsedUnknown);
  if (!validation.valid || !isValidGradient(parsedUnknown)) {
    return {
      ok: false,
      modeUsed: 'json',
      gradient: null,
      gradientJson: jsonText,
      previewCss: null,
      outputCss: null,
      declarationMeta: null,
      errors: validation.errors.map(mapCoreError),
      warnings: validation.warnings.map(mapCoreWarning),
    };
  }

  const gradient = parsedUnknown as Gradient;
  const serialized = serializeWithSettings(
    gradient,
    settings,
    validation.warnings.map(mapCoreWarning),
  );
  if (!serialized.ok || !serialized.finalGradient) {
    return {
      ok: false,
      modeUsed: 'json',
      gradient: null,
      gradientJson: jsonText,
      previewCss: null,
      outputCss: null,
      declarationMeta: null,
      errors: serialized.errors,
      warnings: serialized.warnings,
    };
  }

  return {
    ok: true,
    modeUsed: 'json',
    gradient: serialized.finalGradient,
    gradientJson: JSON.stringify(serialized.finalGradient, null, 2),
    previewCss: serialized.previewCss,
    outputCss: serialized.outputCss,
    declarationMeta: null,
    errors: [],
    warnings: serialized.warnings,
  };
}

export function formatSpanExcerpt(
  source: string,
  span: ParseSourceSpan | undefined,
): { readonly line: number; readonly column: number; readonly snippet: string } | null {
  if (!span) {
    return null;
  }
  const safeStart = Math.max(0, Math.min(span.start, source.length));
  const safeEnd = Math.max(safeStart, Math.min(span.end, source.length));
  const before = source.slice(0, safeStart);
  const lines = before.split('\n');
  const line = lines.length;
  const column = (lines.at(-1)?.length ?? 0) + 1;
  const excerptStart = Math.max(0, safeStart - 16);
  const excerptEnd = Math.min(source.length, Math.max(safeEnd, safeStart + 1) + 16);
  const snippet = source.slice(excerptStart, excerptEnd).replaceAll('\n', ' ');
  return { line, column, snippet };
}
