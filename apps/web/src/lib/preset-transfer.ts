import type { GradientValidationWarning } from '@gradator/core';
import {
  MAX_PRESET_COUNT,
  PRESET_EXPORT_FORMAT,
  PRESET_EXPORT_VERSION,
  cloneUserPreset,
  formatPresetExportDocument,
  generateUserPresetId,
  isSameUserPresetRecord,
  type PresetExport,
  type UserPreset,
} from './preset-schema.ts';

export type ImportItemClassification = 'new' | 'identical' | 'conflict';

export type ImportConflictResolution = 'add-new' | 'overwrite' | 'skip';

export interface PresetImportPlanItem {
  readonly preset: UserPreset;
  readonly classification: ImportItemClassification;
  readonly existingPreset: UserPreset | null;
  readonly warnings: readonly GradientValidationWarning[];
}

export interface PresetImportPlan {
  readonly items: readonly PresetImportPlanItem[];
  readonly counts: {
    readonly total: number;
    readonly newCount: number;
    readonly identicalCount: number;
    readonly conflictCount: number;
  };
}

export type PresetImportApplyResult =
  | {
      readonly ok: true;
      readonly nextPresets: readonly UserPreset[];
      readonly summary: {
        readonly added: number;
        readonly overwritten: number;
        readonly skippedIdentical: number;
        readonly skippedConflict: number;
      };
    }
  | {
      readonly ok: false;
      readonly code: 'UNRESOLVED_CONFLICTS' | 'PRESET_COUNT_EXCEEDED' | 'CONFLICT_STATE_CHANGED';
      readonly message: string;
    };

export function createPresetExportDocument(
  presets: readonly UserPreset[],
  nowIso: string = new Date().toISOString(),
): PresetExport {
  return {
    format: PRESET_EXPORT_FORMAT,
    version: PRESET_EXPORT_VERSION,
    exportedAt: nowIso,
    presets: presets.map((preset) => cloneUserPreset(preset)),
  };
}

export function serializePresetExport(
  presets: readonly UserPreset[],
  nowIso: string = new Date().toISOString(),
): string {
  return formatPresetExportDocument(createPresetExportDocument(presets, nowIso));
}

function sanitizeFilenameSlug(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned.length > 0 ? cleaned : 'preset';
}

export function buildPresetExportFilename(
  presets: readonly UserPreset[],
  now: Date = new Date(),
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  if (presets.length === 1) {
    return `gradator-preset-${sanitizeFilenameSlug(presets[0].name)}.json`;
  }
  return `gradator-presets-${stamp}.json`;
}

export function triggerTextFileDownload(
  filename: string,
  content: string,
  mimeType: string = 'application/json;charset=utf-8',
): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

export function planPresetImport(
  importedPresets: readonly UserPreset[],
  existingPresets: readonly UserPreset[],
  warningsByPresetId: Readonly<Record<string, readonly GradientValidationWarning[]>> = {},
): PresetImportPlan {
  const existingById = new Map<string, UserPreset>();
  for (const preset of existingPresets) {
    existingById.set(preset.id, preset);
  }

  let newCount = 0;
  let identicalCount = 0;
  let conflictCount = 0;

  const items: PresetImportPlanItem[] = importedPresets.map((preset) => {
    const existing = existingById.get(preset.id) ?? null;
    const warnings = warningsByPresetId[preset.id] ?? [];

    if (existing === null) {
      newCount += 1;
      return {
        preset: cloneUserPreset(preset),
        classification: 'new',
        existingPreset: null,
        warnings,
      };
    }

    if (isSameUserPresetRecord(existing, preset)) {
      identicalCount += 1;
      return {
        preset: cloneUserPreset(preset),
        classification: 'identical',
        existingPreset: cloneUserPreset(existing),
        warnings,
      };
    }

    conflictCount += 1;
    return {
      preset: cloneUserPreset(preset),
      classification: 'conflict',
      existingPreset: cloneUserPreset(existing),
      warnings,
    };
  });

  return {
    items,
    counts: {
      total: items.length,
      newCount,
      identicalCount,
      conflictCount,
    },
  };
}

/**
 * Checks whether the live existing preset list changed in any way that alters
 * classification or the compared existing record of any planned import item.
 */
export function hasImportConflictStateChanged(
  plan: PresetImportPlan,
  latestExistingPresets: readonly UserPreset[],
): boolean {
  const latestById = new Map<string, UserPreset>();
  for (const preset of latestExistingPresets) {
    latestById.set(preset.id, preset);
  }

  for (const item of plan.items) {
    const latestExisting = latestById.get(item.preset.id) ?? null;
    if (item.existingPreset === null) {
      if (latestExisting !== null) {
        return true;
      }
      continue;
    }
    if (latestExisting === null) {
      return true;
    }
    if (!isSameUserPresetRecord(item.existingPreset, latestExisting)) {
      return true;
    }
  }

  return false;
}

export function applyPresetImportPlan(
  plan: PresetImportPlan,
  conflictDecisions: Readonly<Record<string, ImportConflictResolution | undefined>>,
  latestExistingPresets: readonly UserPreset[],
  idGenerator: (existingIds: ReadonlySet<string>) => string = generateUserPresetId,
): PresetImportApplyResult {
  if (hasImportConflictStateChanged(plan, latestExistingPresets)) {
    return {
      ok: false,
      code: 'CONFLICT_STATE_CHANGED',
      message:
        'インポート確認中にプリセットが更新されたため、競合条件が変化しました。最新状態で再確認してください。',
    };
  }

  for (const item of plan.items) {
    if (item.classification === 'conflict') {
      const decision = conflictDecisions[item.preset.id];
      if (decision !== 'add-new' && decision !== 'overwrite' && decision !== 'skip') {
        return {
          ok: false,
          code: 'UNRESOLVED_CONFLICTS',
          message: 'すべての ID 競合について処理方法を選択してください。',
        };
      }
    }
  }

  const nextPresets: UserPreset[] = latestExistingPresets.map((preset) => cloneUserPreset(preset));
  const usedIds = new Set<string>(nextPresets.map((preset) => preset.id));

  let added = 0;
  let overwritten = 0;
  let skippedIdentical = 0;
  let skippedConflict = 0;

  for (const item of plan.items) {
    if (item.classification === 'identical') {
      skippedIdentical += 1;
      continue;
    }

    if (item.classification === 'new') {
      nextPresets.push(cloneUserPreset(item.preset));
      usedIds.add(item.preset.id);
      added += 1;
      continue;
    }

    const decision = conflictDecisions[item.preset.id];
    if (decision === 'skip') {
      skippedConflict += 1;
      continue;
    }

    if (decision === 'overwrite') {
      const targetIndex = nextPresets.findIndex((preset) => preset.id === item.preset.id);
      if (targetIndex !== -1) {
        nextPresets[targetIndex] = cloneUserPreset(item.preset);
        overwritten += 1;
      }
      continue;
    }

    // add-new: assign fresh unique preset ID, keep imported metadata & gradient intact
    const newId = idGenerator(usedIds);
    usedIds.add(newId);
    nextPresets.push({
      ...cloneUserPreset(item.preset),
      id: newId,
    });
    added += 1;
  }

  if (nextPresets.length > MAX_PRESET_COUNT) {
    return {
      ok: false,
      code: 'PRESET_COUNT_EXCEEDED',
      message: `インポート後のプリセット件数（${nextPresets.length} 件）が上限（${MAX_PRESET_COUNT} 件）を超えます。`,
    };
  }

  return {
    ok: true,
    nextPresets,
    summary: {
      added,
      overwritten,
      skippedIdentical,
      skippedConflict,
    },
  };
}
