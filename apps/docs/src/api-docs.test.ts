import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { toStableAnchor, type ApiManifest } from '../scripts/generate-api-docs.ts';
import {
  extractHeadingAnchorsFromMarkdown,
  findDuplicateAnchors,
} from '../scripts/verify-api-docs.ts';

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DOCS_DIR = path.resolve(CURRENT_DIR, '..');

describe('API reference anchor uniqueness', () => {
  it('generates distinct deterministic anchors for same-name functions, interfaces, types, and constants', () => {
    expect(toStableAnchor('core', 'function', 'angle')).toBe('core-fn-angle');
    expect(toStableAnchor('core', 'interface', 'Angle')).toBe('core-interface-angle');
    expect(toStableAnchor('core', 'function', 'percentage')).toBe('core-fn-percentage');
    expect(toStableAnchor('core', 'interface', 'Percentage')).toBe('core-interface-percentage');
    expect(toStableAnchor('css', 'variable', 'GRADIENT_SERIALIZE_OPTION_ERROR_CODE')).toBe(
      'css-const-gradient-serialize-option-error-code',
    );
    expect(toStableAnchor('css', 'type', 'GradientSerializeOptionErrorCode')).toBe(
      'css-type-gradient-serialize-option-error-code',
    );
  });

  it('detects duplicate anchors case-insensitively', () => {
    expect(findDuplicateAnchors(['core-fn-angle', 'core-interface-angle'])).toEqual([]);
    expect(findDuplicateAnchors(['core-angle', 'Core-Angle', 'core-length'])).toEqual([
      'Core-Angle',
    ]);
  });

  it('has zero duplicate anchors in committed api-manifest.json and generated API Markdown', () => {
    const manifest = JSON.parse(
      readFileSync(path.join(DOCS_DIR, 'src/generated/api-manifest.json'), 'utf8'),
    ) as ApiManifest;
    const coreMd = readFileSync(path.join(DOCS_DIR, 'content/_generated/api-core.md'), 'utf8');
    const cssMd = readFileSync(path.join(DOCS_DIR, 'content/_generated/api-css.md'), 'utf8');

    for (const pkg of manifest.packages) {
      const manifestAnchors = pkg.symbols.map((sym) => sym.anchor);
      expect(findDuplicateAnchors(manifestAnchors)).toEqual([]);
    }

    const coreHeadings = extractHeadingAnchorsFromMarkdown(coreMd);
    const cssHeadings = extractHeadingAnchorsFromMarkdown(cssMd);
    expect(findDuplicateAnchors(coreHeadings)).toEqual([]);
    expect(findDuplicateAnchors(cssHeadings)).toEqual([]);
    expect(coreHeadings).toContain('core-fn-angle');
    expect(coreHeadings).toContain('core-interface-angle');
    expect(coreHeadings).toContain('core-fn-percentage');
    expect(coreHeadings).toContain('core-interface-percentage');
    expect(cssHeadings).toContain('css-const-gradient-serialize-option-error-code');
    expect(cssHeadings).toContain('css-type-gradient-serialize-option-error-code');
  });
});
