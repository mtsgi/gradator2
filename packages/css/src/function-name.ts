import type { GradientKind } from '@gradator/core';

export function formatGradientFunctionName(kind: GradientKind, repeating: boolean = false): string {
  return repeating ? `repeating-${kind}-gradient` : `${kind}-gradient`;
}
