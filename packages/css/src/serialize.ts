import { validateGradient, type Gradient } from '@gradator/core';
import {
  formatValidatedGradient,
  resolveSerializeDeclarationOptions,
  resolveSerializeGradientOptions,
} from './serialize-internal.ts';
import type {
  GradientSerializeError,
  GradientSerializeResult,
  SerializeDeclarationOptions,
  SerializeGradientOptions,
} from './serialize-result.ts';

export function serializeGradient(
  gradient: Gradient,
  options?: SerializeGradientOptions,
): GradientSerializeResult {
  const validation = validateGradient(gradient);
  const resolved = resolveSerializeGradientOptions(options);

  if (!validation.valid || resolved.errors.length > 0) {
    const errors: readonly GradientSerializeError[] = [...validation.errors, ...resolved.errors];
    return {
      ok: false,
      errors,
      warnings: validation.warnings,
    };
  }

  return {
    ok: true,
    css: formatValidatedGradient(gradient, resolved.colorFormat, resolved.precision),
    warnings: validation.warnings,
  };
}

export function serializeDeclaration(
  gradient: Gradient,
  options?: SerializeDeclarationOptions,
): GradientSerializeResult {
  const validation = validateGradient(gradient);
  const resolved = resolveSerializeDeclarationOptions(options);

  if (!validation.valid || resolved.errors.length > 0) {
    const errors: readonly GradientSerializeError[] = [...validation.errors, ...resolved.errors];
    return {
      ok: false,
      errors,
      warnings: validation.warnings,
    };
  }

  const gradientCss = formatValidatedGradient(gradient, resolved.colorFormat, resolved.precision);
  const suffix = resolved.includeSemicolon ? ';' : '';

  return {
    ok: true,
    css: `${resolved.property}: ${gradientCss}${suffix}`,
    warnings: validation.warnings,
  };
}
