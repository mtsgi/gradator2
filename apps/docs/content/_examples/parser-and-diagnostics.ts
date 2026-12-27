import {
  isGradientParseError,
  isParseDeclarationSuccess,
  isParseGradientFailure,
  isParseGradientSuccess,
  parseDeclaration,
  parseGradient,
  serializeGradient,
} from '@gradator/css';

export function runParserAndDiagnosticsExample(): {
  readonly expandedStopCount: number;
  readonly serializedFromDoublePos: string;
  readonly declarationProperty: string;
  readonly declarationImportant: boolean;
  readonly clampedWarningCodes: readonly string[];
  readonly unsupportedErrorCode: string;
  readonly unsupportedHasSpan: boolean;
} {
  // Double-position color stops expand into two independent ColorStop entries
  const doublePos = parseGradient(
    'linear-gradient(135deg, #38bdf8 0% 25%, 50%, hsl(0.85turn 80% 60%) 100%)',
  );
  if (!isParseGradientSuccess(doublePos)) {
    throw new Error(doublePos.errors.map((error) => error.message).join('; '));
  }

  const serialized = serializeGradient(doublePos.gradient);
  if (!serialized.ok) {
    throw new Error('Expected parsed gradient to serialize');
  }

  // parseDeclaration handles custom properties, unitless 0, and !important metadata
  const declaration = parseDeclaration(
    '--Hero-Bg: conic-gradient(from 0, red 0, blue 1turn) !important;',
    {
      generateId: ({ kind, index }) => `custom-${kind}-${String(index)}`,
    },
  );
  if (!isParseDeclarationSuccess(declaration)) {
    throw new Error(declaration.errors.map((error) => error.message).join('; '));
  }

  // CSS Color 4 parse-time clamping emits a structured COLOR_CHANNEL_CLAMPED warning
  const clamped = parseGradient('linear-gradient(rgb(300 0 0) 0%, rgb(0 0 255 / 1.5) 100%)');
  if (!isParseGradientSuccess(clamped)) {
    throw new Error('Expected clamped RGB gradient to parse with warnings');
  }

  // Unsupported syntax such as oklch() fails safely with UNSUPPORTED_SYNTAX and a source span
  const unsupported = parseGradient('linear-gradient(in oklch, oklch(70% 0.15 240), #ec4899)');
  if (!isParseGradientFailure(unsupported)) {
    throw new Error('Expected oklch() to fail with UNSUPPORTED_SYNTAX');
  }

  const firstError = unsupported.errors[0];
  const unsupportedErrorCode = firstError?.code ?? '';
  const unsupportedHasSpan =
    firstError !== undefined && isGradientParseError(firstError) && firstError.span !== undefined;

  return {
    expandedStopCount: doublePos.gradient.stops.length,
    serializedFromDoublePos: serialized.css,
    declarationProperty: declaration.property,
    declarationImportant: declaration.important,
    clampedWarningCodes: clamped.warnings.map((warning) => warning.code),
    unsupportedErrorCode,
    unsupportedHasSpan,
  };
}
