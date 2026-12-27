import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLAYGROUND_SETTINGS,
  PLAYGROUND_SAMPLES,
  evaluateCssInput,
  evaluateJsonInput,
  formatSpanExcerpt,
  looksLikeDeclaration,
} from './playground-engine.ts';

describe('playground-engine', () => {
  it('parses and serializes all valid sample presets across 6 gradient variants and declarations', () => {
    const validIds = [
      'linear-brand',
      'radial-spotlight',
      'conic-spectrum',
      'repeating-linear',
      'repeating-radial',
      'repeating-conic',
      'css-declaration',
      'warnings-demo',
    ];

    for (const id of validIds) {
      const sample = PLAYGROUND_SAMPLES.find((entry) => entry.id === id);
      expect(sample, `Sample ${id} should exist`).toBeDefined();
      if (!sample) {
        continue;
      }

      const result = evaluateCssInput(sample.css, sample.parseMode, DEFAULT_PLAYGROUND_SETTINGS);
      expect(result.ok, `Sample ${id} should succeed`).toBe(true);
      expect(result.previewCss).toBeTruthy();
      expect(result.outputCss).toBeTruthy();
      expect(result.gradient).not.toBeNull();
      expect(result.gradientJson).toContain('"stops"');
    }
  });

  it('auto-detects declaration mode and preserves property/important metadata', () => {
    const result = evaluateCssInput(
      'background-image: linear-gradient(90deg, red 0%, blue 100%) !important;',
      'auto',
    );
    expect(result.ok).toBe(true);
    expect(result.modeUsed).toBe('declaration');
    expect(result.declarationMeta).toEqual({
      property: 'background-image',
      important: true,
    });
    expect(result.previewCss).toBe('linear-gradient(90deg, rgb(255 0 0) 0%, rgb(0 0 255) 100%)');
  });

  it('surfaces parser and core warnings without failing valid gradients', () => {
    const warningSample = PLAYGROUND_SAMPLES.find((entry) => entry.id === 'warnings-demo');
    expect(warningSample).toBeDefined();
    const result = evaluateCssInput(warningSample?.css ?? '', 'function');
    expect(result.ok).toBe(true);
    const codes = result.warnings.map((w) => w.code);
    expect(codes).toContain('COLOR_CHANNEL_CLAMPED');
    expect(codes).toContain('UNNORMALIZED_ANGLE');
    expect(codes).toContain('UNORDERED_STOPS');
  });

  it('rejects unsupported CSS syntax with UNSUPPORTED_SYNTAX and span and clears previewCss', () => {
    const unsupportedSample = PLAYGROUND_SAMPLES.find((entry) => entry.id === 'unsupported-demo');
    expect(unsupportedSample).toBeDefined();
    const result = evaluateCssInput(unsupportedSample?.css ?? '', 'function');
    expect(result.ok).toBe(false);
    expect(result.previewCss).toBeNull();
    expect(result.outputCss).toBeNull();
    expect(result.errors[0]?.code).toBe('UNSUPPORTED_SYNTAX');
    expect(result.errors[0]?.span).toBeDefined();

    const excerpt = formatSpanExcerpt(unsupportedSample?.css ?? '', result.errors[0]?.span);
    expect(excerpt).not.toBeNull();
    expect(excerpt?.line).toBe(1);
  });

  it('validates unknown JSON safely and produces CSS from valid model JSON', () => {
    const fromCss = evaluateCssInput(
      'repeating-conic-gradient(from 0deg at 50% 50%, #818cf8 0deg 15deg, #1c1f25 15deg 30deg)',
      'function',
    );
    expect(fromCss.ok).toBe(true);

    const fromJson = evaluateJsonInput(fromCss.gradientJson, {
      ...DEFAULT_PLAYGROUND_SETTINGS,
      colorFormat: 'legacy',
      asDeclaration: true,
      property: 'background',
    });
    expect(fromJson.ok).toBe(true);
    expect(fromJson.previewCss).toContain('repeating-conic-gradient(');
    expect(fromJson.outputCss).toMatch(/^background: repeating-conic-gradient\(.+\);$/);
  });

  it('handles malformed JSON syntax and structurally invalid Gradient JSON without throwing', () => {
    const syntaxErr = evaluateJsonInput('{ broken json');
    expect(syntaxErr.ok).toBe(false);
    expect(syntaxErr.previewCss).toBeNull();
    expect(syntaxErr.errors[0]?.code).toBe('JSON_SYNTAX_ERROR');

    const invalidModel = evaluateJsonInput(
      JSON.stringify({
        id: 'bad',
        kind: 'linear',
        repeating: false,
        stops: [{ id: 's1', kind: 'color', color: { space: 'srgb', r: 0, g: 0, b: 0, alpha: 1 } }],
      }),
    );
    expect(invalidModel.ok).toBe(false);
    expect(invalidModel.previewCss).toBeNull();
    expect(invalidModel.errors.map((e) => e.code)).toContain('INSUFFICIENT_COLOR_STOPS');
  });

  it('handles CSS comments containing colons or parentheses cleanly in auto parse mode', () => {
    expect(
      looksLikeDeclaration('/* note: sunset gradient */ linear-gradient(135deg, red, blue)'),
    ).toBe(false);
    const commentedFn = evaluateCssInput(
      '/* note: sunset */ /* author: team */ linear-gradient(135deg, red 0%, blue 100%)',
      'auto',
    );
    expect(commentedFn.ok).toBe(true);
    expect(commentedFn.modeUsed).toBe('function');
    expect(commentedFn.previewCss).toBe(
      'linear-gradient(135deg, rgb(255 0 0) 0%, rgb(0 0 255) 100%)',
    );

    expect(
      looksLikeDeclaration(
        '/* bg (hero) */ background-image /* (v2) */ : linear-gradient(red, blue);',
      ),
    ).toBe(true);
    const commentedDecl = evaluateCssInput(
      '/* bg (hero) */ --hero-bg /* (v2) */ : linear-gradient(90deg, red 0%, blue 100%) !important;',
      'auto',
    );
    expect(commentedDecl.ok).toBe(true);
    expect(commentedDecl.modeUsed).toBe('declaration');
    expect(commentedDecl.declarationMeta).toEqual({
      property: '--hero-bg',
      important: true,
    });

    const unclosedFn = evaluateCssInput('/* unclosed: linear-gradient(red, blue)', 'auto');
    expect(unclosedFn.ok).toBe(false);
    expect(unclosedFn.previewCss).toBeNull();
    expect(unclosedFn.errors[0]?.code).toBe('SYNTAX_ERROR');

    const unclosedDecl = evaluateCssInput('background-image: /* unclosed (comment', 'auto');
    expect(unclosedDecl.ok).toBe(false);
    expect(unclosedDecl.modeUsed).toBe('declaration');
    expect(unclosedDecl.previewCss).toBeNull();
    expect(unclosedDecl.errors[0]?.code).toBe('SYNTAX_ERROR');
  });

  it('applies optional normalization and clears preview/output consistently on serializer errors', () => {
    const normalized = evaluateCssInput(
      'linear-gradient(450deg, rgb(255 0 0) 80%, rgb(0 0 255) 20%)',
      'function',
      {
        ...DEFAULT_PLAYGROUND_SETTINGS,
        applyNormalize: true,
        sortStops: true,
      },
    );
    expect(normalized.ok).toBe(true);
    expect(normalized.previewCss).toBe(
      'linear-gradient(90deg, rgb(0 0 255) 20%, rgb(255 0 0) 80%)',
    );

    const badPropertyCss = evaluateCssInput(
      'background-image: linear-gradient(red, blue);',
      'auto',
      {
        ...DEFAULT_PLAYGROUND_SETTINGS,
        asDeclaration: true,
        property: 'bad property!',
      },
    );
    expect(badPropertyCss.ok).toBe(false);
    expect(badPropertyCss.previewCss).toBeNull();
    expect(badPropertyCss.outputCss).toBeNull();
    expect(badPropertyCss.gradient).toBeNull();
    expect(badPropertyCss.gradientJson).toBe('');
    expect(badPropertyCss.declarationMeta).toBeNull();
    expect(badPropertyCss.errors.map((e) => e.code)).toContain('INVALID_SERIALIZE_OPTION');

    const badPropertyJson = evaluateJsonInput(normalized.gradientJson, {
      ...DEFAULT_PLAYGROUND_SETTINGS,
      asDeclaration: true,
      property: 'bad property!',
    });
    expect(badPropertyJson.ok).toBe(false);
    expect(badPropertyJson.previewCss).toBeNull();
    expect(badPropertyJson.outputCss).toBeNull();
    expect(badPropertyJson.gradient).toBeNull();
    expect(badPropertyJson.errors.map((e) => e.code)).toContain('INVALID_SERIALIZE_OPTION');
  });
});
