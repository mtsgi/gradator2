import {
  angle,
  createColorStop,
  createConicGradient,
  percentage,
  srgb,
  type Gradient,
} from '@gradator/core';
import { describe, expect, it } from 'vitest';
import { BUILTIN_PRESETS } from '../lib/builtin-presets.ts';
import { PRESET_STORAGE_KEY, type StorageLike } from '../lib/preset-repository.ts';
import {
  isSameGradient,
  type StoredPresetDocument,
  type UserPreset,
} from '../lib/preset-schema.ts';
import { useGradientState } from './useGradientState.ts';
import { usePresetState } from './usePresetState.ts';

function createMockStorage(initial: Record<string, string> = {}): StorageLike & {
  readonly data: Map<string, string>;
  failWriteKey?: string;
} {
  const data = new Map<string, string>(Object.entries(initial));
  const mem = {
    data,
    failWriteKey: undefined as string | undefined,
    getItem(key: string): string | null {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      if (mem.failWriteKey === key) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      data.set(key, value);
    },
    removeItem(key: string): void {
      data.delete(key);
    },
  };
  return mem;
}

describe('usePresetState', () => {
  it('starts on builtin catalog tab and switches to My Presets after saving a new preset', async () => {
    const storage = createMockStorage();
    const gradState = useGradientState();
    let tick = 0;
    const presetState = usePresetState({
      gradient: gradState.gradient,
      replaceGradient: gradState.replaceGradient,
      repositoryDeps: { storage, lockRunner: null },
      nowProvider: () => `2026-12-25T10:00:0${tick++}.000Z`,
    });

    expect(presetState.catalogTab.value).toBe('builtin');
    expect(presetState.hasUnsavedChanges.value).toBe(false);

    gradState.setAngleDegrees(90, { commit: true });
    expect(presetState.hasUnsavedChanges.value).toBe(true);

    const saved = await presetState.saveAsNewPreset('My Linear 90');
    expect(saved.ok).toBe(true);
    expect(presetState.catalogTab.value).toBe('user');
    expect(presetState.hasUnsavedChanges.value).toBe(false);
    expect(presetState.activePresetLink.value.source).toBe('user');

    gradState.selectStop('stop-2');
    expect(presetState.hasUnsavedChanges.value).toBe(false);
    presetState.dispose();
  });

  it('enforces Q5 unsaved changes 3 paths and aborts load when save fails', async () => {
    const storage = createMockStorage();
    const gradState = useGradientState();
    const presetState = usePresetState({
      gradient: gradState.gradient,
      replaceGradient: gradState.replaceGradient,
      repositoryDeps: { storage, lockRunner: null },
    });

    const conicBuiltin = BUILTIN_PRESETS.find((p) => p.gradient.kind === 'conic')!;
    const cleanLoad = presetState.requestLoad({ source: 'builtin', preset: conicBuiltin });
    expect(cleanLoad).toEqual({ ok: true, status: 'loaded' });
    expect(gradState.gradient.value.kind).toBe('conic');
    expect(presetState.hasUnsavedChanges.value).toBe(false);

    gradState.setRepeating(true);
    expect(presetState.hasUnsavedChanges.value).toBe(true);
    const radialBuiltin = BUILTIN_PRESETS.find((p) => p.gradient.kind === 'radial')!;
    const dirtyReq = presetState.requestLoad({ source: 'builtin', preset: radialBuiltin });
    expect(dirtyReq).toEqual({ ok: true, status: 'needs-confirmation' });
    expect(gradState.gradient.value.kind).toBe('conic');

    presetState.cancelPendingLoad();
    expect(presetState.pendingLoadRequest.value).toBeNull();
    expect(gradState.gradient.value.kind).toBe('conic');
    expect(gradState.gradient.value.repeating).toBe(true);

    presetState.requestLoad({ source: 'builtin', preset: radialBuiltin });
    storage.failWriteKey = PRESET_STORAGE_KEY;
    const failedSaveLoad = await presetState.confirmLoadSaveAndProceed({
      mode: 'save-as',
      name: 'Will Fail',
    });
    expect(failedSaveLoad.ok).toBe(false);
    expect(gradState.gradient.value.kind).toBe('conic');
    expect(gradState.gradient.value.repeating).toBe(true);
    storage.failWriteKey = undefined;

    const okSaveLoad = await presetState.confirmLoadSaveAndProceed({
      mode: 'save-as',
      name: 'Saved Conic Repeat',
    });
    expect(okSaveLoad).toEqual({ ok: true, status: 'loaded' });
    expect(gradState.gradient.value.kind).toBe('radial');
    expect(presetState.userPresets.value.length).toBe(1);

    gradState.setRepeating(true);
    presetState.requestLoad({ source: 'builtin', preset: conicBuiltin });
    const discarded = presetState.confirmLoadDiscard();
    expect(discarded).toEqual({ ok: true, status: 'loaded' });
    expect(gradState.gradient.value.kind).toBe('conic');
    expect(gradState.gradient.value.repeating).toBe(false);
    presetState.dispose();
  });

  it('detects external favorite toggle and same-timestamp update via full UserPreset snapshot and re-verifies inside lock', async () => {
    const storage = createMockStorage();
    const gradState = useGradientState();
    const fixedTime = '2026-12-25T10:00:00.000Z';
    const presetState = usePresetState({
      gradient: gradState.gradient,
      replaceGradient: gradState.replaceGradient,
      repositoryDeps: { storage, lockRunner: null },
      nowProvider: () => fixedTime,
    });

    const created = await presetState.saveAsNewPreset('Sync Target');
    if (!created.ok) {
      throw new Error('Expected initial preset save to succeed');
    }

    gradState.setAngleDegrees(45, { commit: true });

    const rawDoc = JSON.parse(storage.getItem(PRESET_STORAGE_KEY)!) as StoredPresetDocument;
    const modifiedExternal: UserPreset = {
      ...rawDoc.presets[0],
      favorite: true,
    };
    storage.setItem(
      PRESET_STORAGE_KEY,
      JSON.stringify({
        ...rawDoc,
        revision: rawDoc.revision + 1,
        presets: [modifiedExternal],
      }),
    );

    const firstOverwrite = await presetState.overwriteActivePreset();
    if (firstOverwrite.ok) {
      throw new Error('Expected external modification conflict');
    }
    expect(firstOverwrite.code).toBe('EXTERNAL_MODIFIED');
    expect(presetState.overwriteConflict.value?.externalPreset.favorite).toBe(true);
    expect(presetState.overwriteConflict.value?.isStaleReconfirm).toBe(false);

    const externalSnapshotFromFirstPrompt = presetState.overwriteConflict.value!.externalPreset;
    const rawDoc2 = JSON.parse(storage.getItem(PRESET_STORAGE_KEY)!) as StoredPresetDocument;
    const modifiedAgain: UserPreset = {
      ...rawDoc2.presets[0],
      name: 'Renamed In Tab 2',
    };
    storage.setItem(
      PRESET_STORAGE_KEY,
      JSON.stringify({
        ...rawDoc2,
        revision: rawDoc2.revision + 1,
        presets: [modifiedAgain],
      }),
    );

    const staleRetry = await presetState.overwriteActivePreset({
      confirmedExternalSnapshot: externalSnapshotFromFirstPrompt,
    });
    if (staleRetry.ok) {
      throw new Error('Expected stale reconfirm rejection');
    }
    expect(staleRetry.code).toBe('EXTERNAL_MODIFIED');
    expect(presetState.overwriteConflict.value?.isStaleReconfirm).toBe(true);
    expect(presetState.overwriteConflict.value?.externalPreset.name).toBe('Renamed In Tab 2');

    const finalRetry = await presetState.overwriteActivePreset({
      confirmedExternalSnapshot: presetState.overwriteConflict.value!.externalPreset,
    });
    if (!finalRetry.ok) {
      throw new Error('Expected final confirmed overwrite to succeed');
    }
    expect(finalRetry.preset.name).toBe('Renamed In Tab 2');
    expect(finalRetry.preset.favorite).toBe(true);
    expect(isSameGradient(finalRetry.preset.gradient, gradState.gradient.value)).toBe(true);
    presetState.dispose();
  });

  it('preserves updatedAt when toggling favorite and updates updatedAt on rename', async () => {
    const storage = createMockStorage();
    const gradState = useGradientState();
    let step = 0;
    const times = [
      '2026-12-25T10:00:00.000Z',
      '2026-12-25T10:05:00.000Z',
      '2026-12-25T10:10:00.000Z',
    ];
    const presetState = usePresetState({
      gradient: gradState.gradient,
      replaceGradient: gradState.replaceGradient,
      repositoryDeps: { storage, lockRunner: null },
      nowProvider: () => times[Math.min(step++, times.length - 1)],
    });

    const created = await presetState.saveAsNewPreset('Initial');
    if (!created.ok) {
      throw new Error('Expected save to succeed');
    }

    const favRes = await presetState.toggleFavoritePreset(created.preset.id);
    if (!favRes.ok) {
      throw new Error('Expected favorite toggle to succeed');
    }
    expect(favRes.preset.favorite).toBe(true);
    expect(favRes.preset.updatedAt).toBe('2026-12-25T10:00:00.000Z');

    const renameRes = await presetState.renamePreset(created.preset.id, 'Renamed');
    if (!renameRes.ok) {
      throw new Error('Expected rename to succeed');
    }
    expect(renameRes.preset.name).toBe('Renamed');
    expect(renameRes.preset.updatedAt).toBe('2026-12-25T10:10:00.000Z');
    presetState.dispose();
  });

  it('keeps canvas content intact and prevents re-overwrite when active preset is deleted (Q6)', async () => {
    const storage = createMockStorage();
    const gradState = useGradientState();
    const presetState = usePresetState({
      gradient: gradState.gradient,
      replaceGradient: gradState.replaceGradient,
      repositoryDeps: { storage, lockRunner: null },
    });

    gradState.setAngleDegrees(210, { commit: true });
    const saved = await presetState.saveAsNewPreset('To Delete');
    if (!saved.ok) {
      throw new Error('Expected save to succeed');
    }

    const beforeCanvas = gradState.gradient.value;
    const del = await presetState.deletePreset(saved.preset.id);
    expect(del.ok).toBe(true);

    expect(isSameGradient(gradState.gradient.value, beforeCanvas)).toBe(true);
    expect(presetState.activePresetLink.value.source).toBe('none');
    expect(presetState.canOverwriteActive.value).toBe(false);
    expect(presetState.hasUnsavedChanges.value).toBe(true);

    const tryOverwrite = await presetState.overwriteActivePreset();
    expect(tryOverwrite.ok).toBe(false);
    presetState.dispose();
  });

  it('marks CSS-opened gradients as unsaved and rejects invalid load targets before flushing', () => {
    const storage = createMockStorage();
    const gradState = useGradientState();
    let flushedCount = 0;
    const presetState = usePresetState({
      gradient: gradState.gradient,
      replaceGradient: gradState.replaceGradient,
      beforeCommitEdit: () => {
        flushedCount += 1;
      },
      repositoryDeps: { storage, lockRunner: null },
    });

    const invalidTarget = {
      kind: 'linear',
      id: 'bad',
      repeating: false,
      stops: [createColorStop({ id: 's1', color: srgb(0, 0, 0, 1) })],
    } as unknown as Gradient;
    const badRes = presetState.requestLoad({ source: 'css-import', gradient: invalidTarget });
    expect(badRes.ok).toBe(false);
    expect(flushedCount).toBe(0);

    const validConic = createConicGradient({
      id: 'css-1',
      repeating: false,
      angle: angle(45, 'deg'),
      stops: [
        createColorStop({ id: 's1', color: srgb(255, 0, 0, 1), position: percentage(0) }),
        createColorStop({ id: 's2', color: srgb(0, 0, 255, 1), position: percentage(100) }),
      ],
    });
    const okRes = presetState.requestLoad({ source: 'css-import', gradient: validConic });
    expect(okRes).toEqual({ ok: true, status: 'loaded' });
    expect(presetState.activePresetLink.value.source).toBe('none');
    expect(presetState.hasUnsavedChanges.value).toBe(true);
    presetState.dispose();
  });

  it('aborts deletePreset inside lock when target preset was modified externally after dialog snapshot', async () => {
    const storage = createMockStorage();
    const gradState = useGradientState();
    const presetState = usePresetState({
      gradient: gradState.gradient,
      replaceGradient: gradState.replaceGradient,
      repositoryDeps: { storage, lockRunner: null },
      nowProvider: () => '2026-12-25T10:00:00.000Z',
    });

    const created = await presetState.saveAsNewPreset('Delete Target');
    if (!created.ok) {
      throw new Error('Expected save to succeed');
    }

    // Snapshot captured when delete confirmation dialog opened
    const dialogSnapshot = created.preset;

    // External tab toggles favorite (same timestamp!) and renames the preset
    const rawDoc = JSON.parse(storage.getItem(PRESET_STORAGE_KEY)!) as StoredPresetDocument;
    const modified: UserPreset = {
      ...rawDoc.presets[0],
      name: 'Delete Target Updated Externally',
      favorite: true,
    };
    storage.setItem(
      PRESET_STORAGE_KEY,
      JSON.stringify({
        ...rawDoc,
        revision: rawDoc.revision + 1,
        presets: [modified],
      }),
    );

    // Even if storage event already synced local list, deletePreset MUST check expectedPreset inside lock
    presetState.refreshFromStorage({ isExternal: true });
    const staleDelete = await presetState.deletePreset(dialogSnapshot.id, {
      expectedPreset: dialogSnapshot,
    });
    if (staleDelete.ok) {
      throw new Error('Expected stale delete to be aborted with EXTERNAL_MODIFIED');
    }
    expect(staleDelete.code).toBe('EXTERNAL_MODIFIED');
    expect(staleDelete.externalPreset?.name).toBe('Delete Target Updated Externally');
    expect(staleDelete.externalPreset?.favorite).toBe(true);
    // Preset was NOT deleted
    expect(presetState.userPresets.value.length).toBe(1);

    // Re-confirming with the latest snapshot succeeds
    const confirmedDelete = await presetState.deletePreset(dialogSnapshot.id, {
      expectedPreset: staleDelete.externalPreset,
    });
    expect(confirmedDelete.ok).toBe(true);
    expect(presetState.userPresets.value.length).toBe(0);
    presetState.dispose();
  });

  it('unlinks active preset and marks unsaved on external deletion so re-importing the same ID never re-links it', async () => {
    const storage = createMockStorage();
    const gradState = useGradientState();
    const presetState = usePresetState({
      gradient: gradState.gradient,
      replaceGradient: gradState.replaceGradient,
      repositoryDeps: { storage, lockRunner: null },
      nowProvider: () => '2026-12-25T10:00:00.000Z',
    });

    gradState.setAngleDegrees(75, { commit: true });
    const saved = await presetState.saveAsNewPreset('Externally Deleted');
    if (!saved.ok) {
      throw new Error('Expected save to succeed');
    }
    const savedRecord = saved.preset;
    const canvasBefore = gradState.gradient.value;
    expect(presetState.hasUnsavedChanges.value).toBe(false);
    expect(presetState.activePresetLink.value.source).toBe('user');

    // Another tab deletes the preset while Tab 1 has NOT modified the canvas
    const rawDoc = JSON.parse(storage.getItem(PRESET_STORAGE_KEY)!) as StoredPresetDocument;
    storage.setItem(
      PRESET_STORAGE_KEY,
      JSON.stringify({
        ...rawDoc,
        revision: rawDoc.revision + 1,
        presets: [],
      }),
    );
    presetState.refreshFromStorage({ isExternal: true });

    // Canvas is preserved, active link is unlinked, and state becomes unsaved
    expect(isSameGradient(gradState.gradient.value, canvasBefore)).toBe(true);
    expect(presetState.activePresetLink.value.source).toBe('none');
    expect(presetState.activeSourceNotice.value).toBe('deleted');
    expect(presetState.hasUnsavedChanges.value).toBe(true);
    expect(presetState.canOverwriteActive.value).toBe(false);

    // Loading another preset now requires Q5 confirmation
    const loadReq = presetState.requestLoad({ source: 'builtin', preset: BUILTIN_PRESETS[0] });
    expect(loadReq).toEqual({ ok: true, status: 'needs-confirmation' });
    presetState.cancelPendingLoad();

    // Re-importing a preset with the EXACT SAME ID must NOT silently re-link the editor!
    const { plan, snapshot } = presetState.createImportPlanForParsedPresets([savedRecord], {});
    const importRes = await presetState.commitJsonImport({
      plan,
      decisions: {},
      expectedSnapshot: snapshot,
    });
    expect(importRes.ok).toBe(true);
    expect(presetState.userPresets.value.some((p) => p.id === savedRecord.id)).toBe(true);
    expect(presetState.activePresetLink.value.source).toBe('none');
    expect(presetState.hasUnsavedChanges.value).toBe(true);
    expect(presetState.canOverwriteActive.value).toBe(false);
    presetState.dispose();
  });
});
