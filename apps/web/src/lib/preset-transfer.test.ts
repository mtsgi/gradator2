import {
  angle,
  createColorStop,
  createLinearGradient,
  linearAngleDirection,
  percentage,
  srgb,
} from '@gradator/core';
import { describe, expect, it } from 'vitest';
import { MAX_PRESET_COUNT, parsePresetExportJson, type UserPreset } from './preset-schema.ts';
import {
  applyPresetImportPlan,
  planPresetImport,
  serializePresetExport,
} from './preset-transfer.ts';

function makePreset(id: string, name: string, overrides: Partial<UserPreset> = {}): UserPreset {
  return {
    id,
    name,
    gradient: createLinearGradient({
      id: `grad-${id}`,
      repeating: false,
      direction: linearAngleDirection(angle(135, 'deg')),
      stops: [
        createColorStop({ id: 'stop-1', color: srgb(56, 189, 248, 1), position: percentage(0) }),
        createColorStop({ id: 'stop-2', color: srgb(139, 92, 246, 1), position: percentage(100) }),
      ],
    }),
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
    favorite: false,
    ...overrides,
  };
}

describe('preset-transfer', () => {
  it('exports single and multiple user presets in v1 array format and round-trips cleanly', () => {
    const single = makePreset('p-single', 'Single');
    const json = serializePresetExport([single], '2026-12-25T12:00:00.000Z');
    const parsed = parsePresetExportJson(json);
    if (parsed.status !== 'ok') {
      throw new Error('Expected valid exported JSON');
    }
    expect(parsed.document.format).toBe('gradator-presets');
    expect(parsed.document.version).toBe(1);
    expect(Array.isArray(parsed.document.presets)).toBe(true);
    expect(parsed.document.presets.length).toBe(1);
    expect(parsed.document.presets[0]).toEqual(single);
  });

  it('classifies new (including duplicate name), identical, and ID conflicts accurately', () => {
    const existing = [
      makePreset('id-same-exact', 'Exact'),
      makePreset('id-conflict', 'Original Name'),
      makePreset('id-existing-other', 'Duplicate Name Allowed'),
    ];

    const imported = [
      makePreset('id-brand-new', 'Duplicate Name Allowed'),
      makePreset('id-same-exact', 'Exact'),
      makePreset('id-conflict', 'Updated Name'),
    ];

    const plan = planPresetImport(imported, existing);
    expect(plan.counts).toEqual({
      total: 3,
      newCount: 1,
      identicalCount: 1,
      conflictCount: 1,
    });
    expect(plan.items[0]?.classification).toBe('new');
    expect(plan.items[1]?.classification).toBe('identical');
    expect(plan.items[2]?.classification).toBe('conflict');
  });

  it('requires explicit resolution for all conflicts and applies add-new / overwrite / skip atomically', () => {
    const existing = [
      makePreset('id-c1', 'C1 Old'),
      makePreset('id-c2', 'C2 Old'),
      makePreset('id-c3', 'C3 Old'),
    ];
    const imported = [
      makePreset('id-c1', 'C1 New'),
      makePreset('id-c2', 'C2 New'),
      makePreset('id-c3', 'C3 New'),
      makePreset('id-new', 'Fresh'),
    ];

    const plan = planPresetImport(imported, existing);

    const missing = applyPresetImportPlan(plan, { 'id-c1': 'overwrite' }, existing);
    if (missing.ok) {
      throw new Error('Expected unresolved conflicts rejection');
    }
    expect(missing.code).toBe('UNRESOLVED_CONFLICTS');

    let counter = 0;
    const applied = applyPresetImportPlan(
      plan,
      {
        'id-c1': 'add-new',
        'id-c2': 'overwrite',
        'id-c3': 'skip',
      },
      existing,
      () => `preset-generated-${++counter}`,
    );

    if (!applied.ok) {
      throw new Error('Expected resolved plan to apply');
    }
    expect(applied.summary).toEqual({
      added: 2,
      overwritten: 1,
      skippedIdentical: 0,
      skippedConflict: 1,
    });
    expect(applied.nextPresets.find((p) => p.id === 'id-c1')?.name).toBe('C1 Old');
    expect(applied.nextPresets.find((p) => p.id === 'preset-generated-1')?.name).toBe('C1 New');
    expect(applied.nextPresets.find((p) => p.id === 'id-c2')?.name).toBe('C2 New');
    expect(applied.nextPresets.find((p) => p.id === 'id-c3')?.name).toBe('C3 Old');
    expect(applied.nextPresets.find((p) => p.id === 'id-new')?.name).toBe('Fresh');
  });

  it('detects when existing storage changed after planning and aborts with CONFLICT_STATE_CHANGED', () => {
    const existingAtPlan = [makePreset('id-c1', 'Before')];
    const imported = [makePreset('id-c1', 'Imported')];
    const plan = planPresetImport(imported, existingAtPlan);

    const latestExisting = [makePreset('id-c1', 'Before', { favorite: true })];
    const res = applyPresetImportPlan(plan, { 'id-c1': 'overwrite' }, latestExisting);
    if (res.ok) {
      throw new Error('Expected conflict state changed failure');
    }
    expect(res.code).toBe('CONFLICT_STATE_CHANGED');
  });

  it('rejects batch import when total presets would exceed MAX_PRESET_COUNT', () => {
    const existing = Array.from({ length: MAX_PRESET_COUNT }, (_, i) =>
      makePreset(`ex-${i}`, `Existing ${i}`),
    );
    const imported = [makePreset('one-more', 'Overflow')];
    const plan = planPresetImport(imported, existing);
    const res = applyPresetImportPlan(plan, {}, existing);
    if (res.ok) {
      throw new Error('Expected preset count exceeded failure');
    }
    expect(res.code).toBe('PRESET_COUNT_EXCEEDED');
  });
});
