/**
 * Safe subset of ASCII CSS property names:
 * - Standard or vendor-prefixed properties: optional single leading `-`,
 *   followed by an ASCII letter and ASCII letters/digits/hyphens
 *   (e.g. `background-image`, `background`, `-webkit-mask-image`).
 * - Custom properties: `--` followed by one or more ASCII letters/digits/underscore/hyphen
 *   (e.g. `--my-gradient`, `--bg_1`).
 */
export const SAFE_ASCII_CSS_PROPERTY_PATTERN: RegExp =
  /^(?:--[a-zA-Z0-9_-]+|-?[a-zA-Z][a-zA-Z0-9-]*)$/;

export function isValidCssPropertyName(value: unknown): value is string {
  return typeof value === 'string' && SAFE_ASCII_CSS_PROPERTY_PATTERN.test(value);
}

export function isCustomCssPropertyName(name: string): boolean {
  return name.startsWith('--');
}
