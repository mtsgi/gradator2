import { describe, expect, it } from 'vitest';
import { analyzeCssGradientInput } from './css-import.ts';

describe('css-import', () => {
  it('parses bare gradient functions and CSS declarations in auto mode', () => {
    const fnRes = analyzeCssGradientInput('linear-gradient(135deg, #38bdf8 0%, #8b5cf6 100%)');
    if (fnRes.status !== 'ok') {
      throw new Error('Expected bare gradient function to parse');
    }
    expect(fnRes.resolvedAs).toBe('function');
    expect(fnRes.metadata.functionName).toBe('linear-gradient');
    expect(fnRes.metadata.colorStopCount).toBe(2);
    expect(fnRes.metadata.property).toBeNull();
    expect(fnRes.metadata.important).toBe(false);
    expect(fnRes.metadata.hasDiscardedDeclarationMeta).toBe(false);
    expect(fnRes.previewCss).toContain('linear-gradient(135deg');

    const declRes = analyzeCssGradientInput(
      'background: repeating-conic-gradient(from 0deg, #fbbf24 0deg 15deg, #1e293b 15deg 30deg) !important;',
    );
    if (declRes.status !== 'ok') {
      throw new Error('Expected CSS declaration to parse');
    }
    expect(declRes.resolvedAs).toBe('declaration');
    expect(declRes.metadata.functionName).toBe('repeating-conic-gradient');
    expect(declRes.metadata.property).toBe('background');
    expect(declRes.metadata.important).toBe(true);
    expect(declRes.metadata.hasDiscardedDeclarationMeta).toBe(true);
  });

  it('surfaces parser and core warnings without failing valid inputs', () => {
    const res = analyzeCssGradientInput('linear-gradient(450deg, rgb(300 0 0) 80%, blue 20%)');
    if (res.status !== 'ok') {
      throw new Error('Expected warning-only input to succeed');
    }
    const codes = res.warnings.map((w) => w.code);
    expect(codes).toContain('COLOR_CHANNEL_CLAMPED');
    expect(codes).toContain('UNNORMALIZED_ANGLE');
    expect(codes).toContain('UNORDERED_STOPS');
  });

  it('rejects unsupported CSS syntax with structured span locations', () => {
    const multiLayer = analyzeCssGradientInput(
      'linear-gradient(red, blue), linear-gradient(green, yellow)',
    );
    if (multiLayer.status !== 'error') {
      throw new Error('Expected multi-layer error');
    }
    expect(multiLayer.errors[0]?.code).toBe('UNSUPPORTED_SYNTAX');
    expect(multiLayer.errors[0]?.location?.line).toBe(1);

    const varSyntax = analyzeCssGradientInput('linear-gradient(var(--a), blue)');
    if (varSyntax.status !== 'error') {
      throw new Error('Expected var() error');
    }
    expect(varSyntax.errors[0]?.code).toBe('UNSUPPORTED_SYNTAX');
    expect(varSyntax.errors[0]?.location).not.toBeNull();

    const oklchSyntax = analyzeCssGradientInput('linear-gradient(oklch(0.7 0.2 200), blue)');
    if (oklchSyntax.status !== 'error') {
      throw new Error('Expected oklch() error');
    }
    expect(oklchSyntax.errors[0]?.code).toBe('UNSUPPORTED_SYNTAX');
  });

  it('returns empty status for whitespace-only input', () => {
    expect(analyzeCssGradientInput('   \n  ').status).toBe('empty');
  });
});
