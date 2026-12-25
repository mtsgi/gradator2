import {
  angle,
  createColorStop,
  createLinearGradient,
  linearAngleDirection,
  percentage,
  srgb,
} from '@gradator/core';
import { describe, expect, it } from 'vitest';
import {
  PRESET_BACKUP_KEY,
  PRESET_STORAGE_KEY,
  commitPresetMutation,
  getRawSnapshotFromReadResult,
  readPresetStorage,
  resetCorruptedStorage,
  restoreFromBackup,
  type LockRunner,
  type StorageLike,
} from './preset-repository.ts';
import {
  PRESET_STORAGE_FORMAT,
  PRESET_STORAGE_VERSION,
  type StoredPresetDocument,
  type UserPreset,
} from './preset-schema.ts';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  readonly data: Map<string, string>;
  failOnKey?: { readonly key: string; readonly error: Error };
  failOnRead?: Error;
} {
  const data = new Map<string, string>(Object.entries(initial));
  const mem = {
    data,
    failOnKey: undefined as { readonly key: string; readonly error: Error } | undefined,
    failOnRead: undefined as Error | undefined,
    getItem(key: string): string | null {
      if (mem.failOnRead) {
        throw mem.failOnRead;
      }
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      if (mem.failOnKey && mem.failOnKey.key === key) {
        throw mem.failOnKey.error;
      }
      data.set(key, value);
    },
    removeItem(key: string): void {
      data.delete(key);
    },
  };
  return mem;
}

function makePreset(id: string, name: string): UserPreset {
  return {
    id,
    name,
    gradient: createLinearGradient({
      id: `grad-${id}`,
      repeating: false,
      direction: linearAngleDirection(angle(90, 'deg')),
      stops: [
        createColorStop({ id: 'stop-1', color: srgb(10, 20, 30, 1), position: percentage(0) }),
        createColorStop({ id: 'stop-2', color: srgb(200, 210, 220, 1), position: percentage(100) }),
      ],
    }),
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
    favorite: false,
  };
}

function makeStoredDoc(presets: readonly UserPreset[], revision = 1): string {
  const doc: StoredPresetDocument = {
    format: PRESET_STORAGE_FORMAT,
    version: PRESET_STORAGE_VERSION,
    revision,
    updatedAt: '2026-12-25T10:00:00.000Z',
    presets,
  };
  return JSON.stringify(doc);
}

describe('preset-repository', () => {
  it('writes primary and creates 1-generation backup of prior valid primary before updating', async () => {
    const storage = createMemoryStorage();
    const initial = readPresetStorage({ storage });
    expect(initial.status).toBe('empty');

    const p1 = makePreset('p-1', 'First');
    const w1 = await commitPresetMutation({
      expectedSnapshot: getRawSnapshotFromReadResult(initial),
      nowIso: '2026-12-25T10:01:00.000Z',
      deps: { storage, lockRunner: null },
      mutate: () => ({ ok: true, nextPresets: [p1] }),
    });
    expect(w1.ok).toBe(true);
    expect(storage.data.get(PRESET_BACKUP_KEY)).toBeUndefined();

    const after1 = readPresetStorage({ storage });
    expect(after1.status).toBe('ok');
    const rawPrimaryAfter1 = after1.rawPrimary;

    const p2 = makePreset('p-2', 'Second');
    const w2 = await commitPresetMutation({
      expectedSnapshot: getRawSnapshotFromReadResult(after1),
      nowIso: '2026-12-25T10:02:00.000Z',
      deps: { storage, lockRunner: null },
      mutate: (prev) => ({ ok: true, nextPresets: [...prev, p2] }),
    });
    expect(w2.ok).toBe(true);
    expect(storage.data.get(PRESET_BACKUP_KEY)).toBe(rawPrimaryAfter1);
    const after2 = readPresetStorage({ storage });
    if (after2.status !== 'ok') {
      throw new Error('Expected ok status after second write');
    }
    expect(after2.document.revision).toBe(2);
    expect(after2.document.presets.map((p) => p.id)).toEqual(['p-1', 'p-2']);
    expect(after2.hasValidBackup).toBe(true);
  });

  it('aborts without overwriting primary when backup write fails (QuotaExceededError)', async () => {
    const initialRaw = makeStoredDoc([makePreset('p-1', 'First')], 1);
    const storage = createMemoryStorage({ [PRESET_STORAGE_KEY]: initialRaw });
    storage.failOnKey = {
      key: PRESET_BACKUP_KEY,
      error: new DOMException('Quota exceeded', 'QuotaExceededError'),
    };

    const before = readPresetStorage({ storage });
    const res = await commitPresetMutation({
      expectedSnapshot: getRawSnapshotFromReadResult(before),
      deps: { storage, lockRunner: null },
      mutate: (prev) => ({ ok: true, nextPresets: [...prev, makePreset('p-2', 'Second')] }),
    });

    if (res.ok) {
      throw new Error('Expected backup quota error');
    }
    expect(res.code).toBe('QUOTA_EXCEEDED');
    expect(res.phase).toBe('backup');
    expect(storage.data.get(PRESET_STORAGE_KEY)).toBe(initialRaw);
  });

  it('preserves existing primary when primary write fails and returns structured error', async () => {
    const initialRaw = makeStoredDoc([makePreset('p-1', 'First')], 1);
    const storage = createMemoryStorage({ [PRESET_STORAGE_KEY]: initialRaw });
    storage.failOnKey = {
      key: PRESET_STORAGE_KEY,
      error: new DOMException('Quota exceeded', 'QuotaExceededError'),
    };

    const before = readPresetStorage({ storage });
    const res = await commitPresetMutation({
      expectedSnapshot: getRawSnapshotFromReadResult(before),
      deps: { storage, lockRunner: null },
      mutate: (prev) => ({ ok: true, nextPresets: [...prev, makePreset('p-2', 'Second')] }),
    });

    if (res.ok) {
      throw new Error('Expected primary quota error');
    }
    expect(res.code).toBe('QUOTA_EXCEEDED');
    expect(res.phase).toBe('primary');
    expect(storage.data.get(PRESET_STORAGE_KEY)).toBe(initialRaw);
  });

  it('handles storage access denial safely', () => {
    const storage = createMemoryStorage();
    storage.failOnRead = new DOMException('Access denied', 'SecurityError');
    const state = readPresetStorage({ storage });
    expect(state.status).toBe('unavailable');
  });

  it('detects missing primary WITH valid backup instead of treating as empty, and supports locked restore', async () => {
    const backupRaw = makeStoredDoc([makePreset('p-1', 'Recovered')], 4);
    const storage = createMemoryStorage({ [PRESET_BACKUP_KEY]: backupRaw });

    const state = readPresetStorage({ storage });
    if (state.status !== 'primary-missing-with-backup') {
      throw new Error('Expected primary-missing-with-backup status');
    }
    expect(state.recoverableBackup.presets.length).toBe(1);

    const blockedWrite = await commitPresetMutation({
      expectedSnapshot: getRawSnapshotFromReadResult(state),
      deps: { storage, lockRunner: null },
      mutate: () => ({ ok: true, nextPresets: [] }),
    });
    if (blockedWrite.ok) {
      throw new Error('Expected write to be blocked when primary missing with backup');
    }
    expect(blockedWrite.code).toBe('STORAGE_CORRUPTED');

    let lockUsed = false;
    const lockRunner: LockRunner = async (_name, task) => {
      lockUsed = true;
      return await task();
    };
    const restored = await restoreFromBackup({
      expectedSnapshot: getRawSnapshotFromReadResult(state),
      deps: { storage, lockRunner },
    });
    expect(lockUsed).toBe(true);
    if (!restored.ok) {
      throw new Error('Expected restoreFromBackup to succeed');
    }
    expect(restored.document.presets[0]?.name).toBe('Recovered');
    expect(restored.document.revision).toBe(5);
  });

  it('aborts restoreFromBackup and resetCorruptedStorage if another tab modifies storage after confirmation opened', async () => {
    const backupRaw = makeStoredDoc([makePreset('p-1', 'Backup V1')], 2);
    const storage = createMemoryStorage({
      [PRESET_STORAGE_KEY]: '{broken-json',
      [PRESET_BACKUP_KEY]: backupRaw,
    });

    const stateWhenDialogOpened = readPresetStorage({ storage });
    expect(stateWhenDialogOpened.status).toBe('corrupted');
    const expectedSnapshot = getRawSnapshotFromReadResult(stateWhenDialogOpened);

    const otherTabRaw = makeStoredDoc([makePreset('p-other', 'From Tab 2')], 10);
    storage.setItem(PRESET_STORAGE_KEY, otherTabRaw);

    const restoreRes = await restoreFromBackup({
      expectedSnapshot,
      deps: { storage, lockRunner: null },
    });
    if (restoreRes.ok) {
      throw new Error('Expected restore conflict');
    }
    expect(restoreRes.code).toBe('STORAGE_CONFLICT');
    expect(storage.data.get(PRESET_STORAGE_KEY)).toBe(otherTabRaw);

    const resetRes = await resetCorruptedStorage({
      expectedSnapshot,
      deps: { storage, lockRunner: null },
    });
    if (resetRes.ok) {
      throw new Error('Expected reset conflict');
    }
    expect(resetRes.code).toBe('STORAGE_CONFLICT');
    expect(storage.data.get(PRESET_STORAGE_KEY)).toBe(otherTabRaw);
  });

  it('protects future schema versions on BOTH primary and backup keys against overwrite/restore/reset', async () => {
    const futureDoc = JSON.stringify({
      format: PRESET_STORAGE_FORMAT,
      version: 2,
      revision: 1,
      updatedAt: '2026-12-25T12:00:00.000Z',
      presets: [],
    });

    const storagePrimaryFuture = createMemoryStorage({
      [PRESET_STORAGE_KEY]: futureDoc,
      [PRESET_BACKUP_KEY]: makeStoredDoc([makePreset('p-1', 'Old')], 1),
    });
    const readA = readPresetStorage({ storage: storagePrimaryFuture });
    if (readA.status !== 'future-version') {
      throw new Error('Expected future-version on primary');
    }
    expect(readA.futureSource).toBe('primary');
    expect(readA.detectedVersion).toBe(2);

    const writeA = await commitPresetMutation({
      expectedSnapshot: getRawSnapshotFromReadResult(readA),
      deps: { storage: storagePrimaryFuture, lockRunner: null },
      mutate: () => ({ ok: true, nextPresets: [] }),
    });
    if (writeA.ok) {
      throw new Error('Expected write protection on primary future-version');
    }
    expect(writeA.code).toBe('FUTURE_VERSION_PROTECTED');
    expect(storagePrimaryFuture.data.get(PRESET_STORAGE_KEY)).toBe(futureDoc);

    const resetA = await resetCorruptedStorage({
      expectedSnapshot: getRawSnapshotFromReadResult(readA),
      deps: { storage: storagePrimaryFuture, lockRunner: null },
    });
    if (resetA.ok) {
      throw new Error('Expected reset protection on primary future-version');
    }
    expect(resetA.code).toBe('FUTURE_VERSION_PROTECTED');

    const validPrimary = makeStoredDoc([makePreset('p-1', 'V1')], 1);
    const storageBackupFuture = createMemoryStorage({
      [PRESET_STORAGE_KEY]: validPrimary,
      [PRESET_BACKUP_KEY]: futureDoc,
    });
    const readB = readPresetStorage({ storage: storageBackupFuture });
    if (readB.status !== 'future-version') {
      throw new Error('Expected future-version on backup');
    }
    expect(readB.futureSource).toBe('backup');
    expect(readB.readablePrimaryDocument?.presets.length).toBe(1);

    const writeB = await commitPresetMutation({
      expectedSnapshot: getRawSnapshotFromReadResult(readB),
      deps: { storage: storageBackupFuture, lockRunner: null },
      mutate: () => ({ ok: true, nextPresets: [] }),
    });
    if (writeB.ok) {
      throw new Error('Expected write protection on backup future-version');
    }
    expect(writeB.code).toBe('FUTURE_VERSION_PROTECTED');
    expect(storageBackupFuture.data.get(PRESET_BACKUP_KEY)).toBe(futureDoc);
  });

  it('detects cross-tab revision/snapshot conflicts on normal writes', async () => {
    const storage = createMemoryStorage({
      [PRESET_STORAGE_KEY]: makeStoredDoc([makePreset('p-1', 'Tab 1')], 1),
    });
    const tab1Read = readPresetStorage({ storage });
    const tab1Snapshot = getRawSnapshotFromReadResult(tab1Read);

    storage.setItem(
      PRESET_STORAGE_KEY,
      makeStoredDoc([makePreset('p-1', 'Tab 1'), makePreset('p-2', 'Tab 2')], 2),
    );

    const tab1Write = await commitPresetMutation({
      expectedSnapshot: tab1Snapshot,
      deps: { storage, lockRunner: null },
      mutate: (prev) => ({ ok: true, nextPresets: [...prev, makePreset('p-3', 'Tab 1 New')] }),
    });
    if (tab1Write.ok) {
      throw new Error('Expected storage conflict');
    }
    expect(tab1Write.code).toBe('STORAGE_CONFLICT');
    expect(tab1Write.latestState?.status).toBe('ok');
  });

  it('protects >2 MiB future-version storage on BOTH primary and backup keys against overwrite, restore, and reset', async () => {
    const oversizedFutureDoc = JSON.stringify({
      futurePayload: 'z'.repeat(2 * 1024 * 1024 + 8192),
      format: PRESET_STORAGE_FORMAT,
      version: 2,
      revision: 1,
      updatedAt: '2026-12-25T12:00:00.000Z',
      presets: [],
    });

    // 1. Oversized future version in primary key
    const primaryStorage = createMemoryStorage({
      [PRESET_STORAGE_KEY]: oversizedFutureDoc,
      [PRESET_BACKUP_KEY]: makeStoredDoc([makePreset('p-1', 'Old V1')], 1),
    });
    const readPrimary = readPresetStorage({ storage: primaryStorage });
    if (readPrimary.status !== 'future-version') {
      throw new Error(`Expected future-version on primary, got ${readPrimary.status}`);
    }
    expect(readPrimary.futureSource).toBe('primary');
    expect(readPrimary.detectedVersion).toBe(2);

    const resetPrimary = await resetCorruptedStorage({
      expectedSnapshot: getRawSnapshotFromReadResult(readPrimary),
      deps: { storage: primaryStorage, lockRunner: null },
    });
    if (resetPrimary.ok) {
      throw new Error('Expected reset to be blocked on oversized primary future version');
    }
    expect(resetPrimary.code).toBe('FUTURE_VERSION_PROTECTED');
    expect(primaryStorage.data.get(PRESET_STORAGE_KEY)).toBe(oversizedFutureDoc);

    const restorePrimary = await restoreFromBackup({
      expectedSnapshot: getRawSnapshotFromReadResult(readPrimary),
      deps: { storage: primaryStorage, lockRunner: null },
    });
    if (restorePrimary.ok) {
      throw new Error('Expected restore to be blocked on oversized primary future version');
    }
    expect(restorePrimary.code).toBe('FUTURE_VERSION_PROTECTED');
    expect(primaryStorage.data.get(PRESET_STORAGE_KEY)).toBe(oversizedFutureDoc);

    // 2. Oversized future version in backup key (even when primary is missing or valid v1)
    const backupStorage = createMemoryStorage({
      [PRESET_STORAGE_KEY]: makeStoredDoc([makePreset('p-1', 'V1')], 1),
      [PRESET_BACKUP_KEY]: oversizedFutureDoc,
    });
    const readBackup = readPresetStorage({ storage: backupStorage });
    if (readBackup.status !== 'future-version') {
      throw new Error(`Expected future-version on backup, got ${readBackup.status}`);
    }
    expect(readBackup.futureSource).toBe('backup');
    expect(readBackup.detectedVersion).toBe(2);

    const writeBackup = await commitPresetMutation({
      expectedSnapshot: getRawSnapshotFromReadResult(readBackup),
      deps: { storage: backupStorage, lockRunner: null },
      mutate: () => ({ ok: true, nextPresets: [] }),
    });
    if (writeBackup.ok) {
      throw new Error('Expected write to be blocked when backup has oversized future version');
    }
    expect(writeBackup.code).toBe('FUTURE_VERSION_PROTECTED');
    expect(backupStorage.data.get(PRESET_BACKUP_KEY)).toBe(oversizedFutureDoc);

    const resetBackup = await resetCorruptedStorage({
      expectedSnapshot: getRawSnapshotFromReadResult(readBackup),
      deps: { storage: backupStorage, lockRunner: null },
    });
    if (resetBackup.ok) {
      throw new Error('Expected reset to be blocked when backup has oversized future version');
    }
    expect(resetBackup.code).toBe('FUTURE_VERSION_PROTECTED');
    expect(backupStorage.data.get(PRESET_BACKUP_KEY)).toBe(oversizedFutureDoc);
  });
});
