import type { GradientValidationWarning } from '@gradator/core';
import {
  PRESET_STORAGE_FORMAT,
  PRESET_STORAGE_VERSION,
  parseStoredPresetDocumentJson,
  validateUserPresetsForSave,
  type PresetSchemaIssue,
  type StoredPresetDocument,
  type UserPreset,
} from './preset-schema.ts';

export const PRESET_STORAGE_KEY = 'gradator2.presets';
export const PRESET_BACKUP_KEY = 'gradator2.presets.backup';
export const PRESET_LOCK_NAME = 'gradator2.presets.lock';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type LockRunner = <T>(name: string, task: () => Promise<T> | T) => Promise<T>;

export interface PresetRepositoryDeps {
  readonly storage?: StorageLike | null;
  readonly lockRunner?: LockRunner | null;
}

export interface StorageRawSnapshot {
  readonly rawPrimary: string | null;
  readonly rawBackup: string | null;
  readonly revision: number;
}

export type PresetStorageReadResult =
  | {
      readonly status: 'empty';
      readonly rawPrimary: null;
      readonly rawBackup: null;
      readonly document: StoredPresetDocument;
      readonly warningsByPresetId: Readonly<Record<string, readonly GradientValidationWarning[]>>;
      readonly hasValidBackup: false;
    }
  | {
      readonly status: 'ok';
      readonly rawPrimary: string;
      readonly rawBackup: string | null;
      readonly document: StoredPresetDocument;
      readonly warningsByPresetId: Readonly<Record<string, readonly GradientValidationWarning[]>>;
      readonly hasValidBackup: boolean;
    }
  | {
      readonly status: 'primary-missing-with-backup';
      readonly rawPrimary: null;
      readonly rawBackup: string;
      readonly recoverableBackup: StoredPresetDocument;
      readonly warningsByPresetId: Readonly<Record<string, readonly GradientValidationWarning[]>>;
    }
  | {
      readonly status: 'corrupted';
      readonly reason: 'primary-corrupted' | 'primary-missing-backup-corrupted';
      readonly rawPrimary: string | null;
      readonly rawBackup: string | null;
      readonly issues: readonly PresetSchemaIssue[];
      readonly recoverableBackup: StoredPresetDocument | null;
    }
  | {
      readonly status: 'future-version';
      readonly futureSource: 'primary' | 'backup';
      readonly detectedVersion: number;
      readonly rawPrimary: string | null;
      readonly rawBackup: string | null;
      readonly issues: readonly PresetSchemaIssue[];
      readonly readablePrimaryDocument: StoredPresetDocument | null;
      readonly warningsByPresetId: Readonly<Record<string, readonly GradientValidationWarning[]>>;
    }
  | {
      readonly status: 'unavailable';
      readonly rawPrimary: null;
      readonly rawBackup: null;
      readonly message: string;
    };

export type PresetWriteErrorCode =
  | 'QUOTA_EXCEEDED'
  | 'STORAGE_ACCESS_DENIED'
  | 'WRITE_FAILED'
  | 'STORAGE_CONFLICT'
  | 'FUTURE_VERSION_PROTECTED'
  | 'STORAGE_CORRUPTED'
  | 'VALIDATION_ERROR'
  | 'PRESET_CONFLICT'
  | 'NO_BACKUP_AVAILABLE';

export type PresetMutationResult =
  | {
      readonly ok: true;
      readonly nextPresets: readonly UserPreset[];
    }
  | {
      readonly ok: false;
      readonly code: 'PRESET_CONFLICT' | 'VALIDATION_ERROR';
      readonly message: string;
      readonly issues?: readonly PresetSchemaIssue[];
    };

export type PresetWriteResult =
  | {
      readonly ok: true;
      readonly document: StoredPresetDocument;
      readonly rawPrimary: string;
      readonly rawBackup: string | null;
      readonly warningsByPresetId: Readonly<Record<string, readonly GradientValidationWarning[]>>;
    }
  | {
      readonly ok: false;
      readonly code: PresetWriteErrorCode;
      readonly phase?: 'read' | 'validate' | 'backup' | 'primary';
      readonly message: string;
      readonly issues?: readonly PresetSchemaIssue[];
      readonly latestState?: PresetStorageReadResult;
    };

function resolveStorage(deps?: PresetRepositoryDeps):
  | {
      readonly ok: true;
      readonly storage: StorageLike;
    }
  | {
      readonly ok: false;
      readonly message: string;
    } {
  if (deps && 'storage' in deps) {
    if (deps.storage === null || deps.storage === undefined) {
      return { ok: false, message: 'localStorage が利用できない環境です。' };
    }
    return { ok: true, storage: deps.storage };
  }
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ok: false, message: 'localStorage が利用できない環境です。' };
    }
    return { ok: true, storage: window.localStorage };
  } catch (caught: unknown) {
    return {
      ok: false,
      message: `localStorage へのアクセスが拒否されました: ${caught instanceof Error ? caught.message : String(caught)}`,
    };
  }
}

export function isWebLocksSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.locks !== 'undefined' &&
    typeof navigator.locks.request === 'function'
  );
}

async function runWithLock<T>(task: () => Promise<T> | T, deps?: PresetRepositoryDeps): Promise<T> {
  if (deps && 'lockRunner' in deps) {
    if (deps.lockRunner) {
      return await deps.lockRunner(PRESET_LOCK_NAME, task);
    }
    return await task();
  }
  if (isWebLocksSupported()) {
    try {
      return await navigator.locks.request(PRESET_LOCK_NAME, async () => await task());
    } catch {
      // Fallback safely if navigator.locks throws in restricted contexts
      return await task();
    }
  }
  return await task();
}

function classifyStorageError(caught: unknown): {
  readonly code: 'QUOTA_EXCEEDED' | 'STORAGE_ACCESS_DENIED' | 'WRITE_FAILED';
  readonly message: string;
} {
  if (caught instanceof DOMException) {
    if (
      caught.name === 'QuotaExceededError' ||
      caught.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      caught.code === 22 ||
      caught.code === 1014
    ) {
      return {
        code: 'QUOTA_EXCEEDED',
        message:
          'localStorage の保存容量上限を超えました。不要なプリセットを削除するか、JSON エクスポートで退避してください。',
      };
    }
    if (caught.name === 'SecurityError') {
      return {
        code: 'STORAGE_ACCESS_DENIED',
        message: 'ブラウザ設定により localStorage への書き込みが拒否されました。',
      };
    }
  }
  if (caught instanceof Error) {
    const lower = caught.message.toLowerCase();
    if (lower.includes('quota')) {
      return {
        code: 'QUOTA_EXCEEDED',
        message:
          'localStorage の保存容量上限を超えました。不要なプリセットを削除するか、JSON エクスポートで退避してください。',
      };
    }
    if (lower.includes('denied') || lower.includes('security') || lower.includes('disabled')) {
      return {
        code: 'STORAGE_ACCESS_DENIED',
        message: `localStorage へのアクセスが拒否されました: ${caught.message}`,
      };
    }
    return {
      code: 'WRITE_FAILED',
      message: `localStorage への保存に失敗しました: ${caught.message}`,
    };
  }
  return {
    code: 'WRITE_FAILED',
    message: 'localStorage への保存に失敗しました。',
  };
}

type InspectedEntry =
  | { readonly state: 'missing' }
  | {
      readonly state: 'ok';
      readonly raw: string;
      readonly document: StoredPresetDocument;
      readonly warningsByPresetId: Readonly<Record<string, readonly GradientValidationWarning[]>>;
    }
  | {
      readonly state: 'future-version';
      readonly raw: string;
      readonly detectedVersion: number;
      readonly issues: readonly PresetSchemaIssue[];
    }
  | {
      readonly state: 'corrupted';
      readonly raw: string;
      readonly issues: readonly PresetSchemaIssue[];
    };

function inspectRawStorageEntry(raw: string | null): InspectedEntry {
  if (raw === null) {
    return { state: 'missing' };
  }
  const parsed = parseStoredPresetDocumentJson(raw);
  if (parsed.status === 'ok') {
    return {
      state: 'ok',
      raw,
      document: parsed.document,
      warningsByPresetId: parsed.warningsByPresetId,
    };
  }
  if (parsed.status === 'future-version') {
    return {
      state: 'future-version',
      raw,
      detectedVersion: parsed.detectedVersion,
      issues: parsed.issues,
    };
  }
  return {
    state: 'corrupted',
    raw,
    issues: parsed.issues,
  };
}

function createEmptyDocument(): StoredPresetDocument {
  return {
    format: PRESET_STORAGE_FORMAT,
    version: PRESET_STORAGE_VERSION,
    revision: 0,
    updatedAt: '',
    presets: [],
  };
}

/**
 * Reads and inspects BOTH primary (`gradator2.presets`) and backup
 * (`gradator2.presets.backup`) keys without mutating storage.
 *
 * - Protects future schema versions on BOTH primary and backup keys.
 * - Detects a missing primary key when a backup exists instead of treating storage as empty.
 * - Never auto-overwrites corrupted data.
 */
export function readPresetStorage(deps?: PresetRepositoryDeps): PresetStorageReadResult {
  const storageRes = resolveStorage(deps);
  if (!storageRes.ok) {
    return {
      status: 'unavailable',
      rawPrimary: null,
      rawBackup: null,
      message: storageRes.message,
    };
  }

  let rawPrimary: string | null;
  let rawBackup: string | null;
  try {
    rawPrimary = storageRes.storage.getItem(PRESET_STORAGE_KEY);
    rawBackup = storageRes.storage.getItem(PRESET_BACKUP_KEY);
  } catch (caught: unknown) {
    const classified = classifyStorageError(caught);
    return {
      status: 'unavailable',
      rawPrimary: null,
      rawBackup: null,
      message: classified.message,
    };
  }

  const primary = inspectRawStorageEntry(rawPrimary);
  const backup = inspectRawStorageEntry(rawBackup);

  // Protect future versions on primary first, then backup.
  if (primary.state === 'future-version') {
    return {
      status: 'future-version',
      futureSource: 'primary',
      detectedVersion: primary.detectedVersion,
      rawPrimary,
      rawBackup,
      issues: primary.issues,
      readablePrimaryDocument: null,
      warningsByPresetId: {},
    };
  }

  if (backup.state === 'future-version') {
    return {
      status: 'future-version',
      futureSource: 'backup',
      detectedVersion: backup.detectedVersion,
      rawPrimary,
      rawBackup,
      issues: backup.issues,
      readablePrimaryDocument: primary.state === 'ok' ? primary.document : null,
      warningsByPresetId: primary.state === 'ok' ? primary.warningsByPresetId : {},
    };
  }

  if (primary.state === 'missing') {
    if (backup.state === 'ok') {
      return {
        status: 'primary-missing-with-backup',
        rawPrimary: null,
        rawBackup: backup.raw,
        recoverableBackup: backup.document,
        warningsByPresetId: backup.warningsByPresetId,
      };
    }
    if (backup.state === 'corrupted') {
      return {
        status: 'corrupted',
        reason: 'primary-missing-backup-corrupted',
        rawPrimary: null,
        rawBackup: backup.raw,
        issues: backup.issues,
        recoverableBackup: null,
      };
    }
    return {
      status: 'empty',
      rawPrimary: null,
      rawBackup: null,
      document: createEmptyDocument(),
      warningsByPresetId: {},
      hasValidBackup: false,
    };
  }

  if (primary.state === 'corrupted') {
    return {
      status: 'corrupted',
      reason: 'primary-corrupted',
      rawPrimary: primary.raw,
      rawBackup,
      issues: primary.issues,
      recoverableBackup: backup.state === 'ok' ? backup.document : null,
    };
  }

  return {
    status: 'ok',
    rawPrimary: primary.raw,
    rawBackup,
    document: primary.document,
    warningsByPresetId: primary.warningsByPresetId,
    hasValidBackup: backup.state === 'ok',
  };
}

export function getRawSnapshotFromReadResult(state: PresetStorageReadResult): StorageRawSnapshot {
  const revision =
    state.status === 'ok' || state.status === 'empty'
      ? state.document.revision
      : state.status === 'future-version' && state.readablePrimaryDocument !== null
        ? state.readablePrimaryDocument.revision
        : 0;
  return {
    rawPrimary: state.rawPrimary,
    rawBackup: state.rawBackup,
    revision,
  };
}

/**
 * Serialized (Web Locks when supported) read-modify-write transaction with:
 * - Pre-write re-read and raw snapshot + revision verification
 * - Full validation + round-trip JSON byte-size validation prior to touching storage
 * - 1-generation backup write BEFORE primary update (aborts if backup fails)
 */
export async function commitPresetMutation(options: {
  readonly expectedSnapshot: StorageRawSnapshot;
  readonly mutate: (
    currentPresets: readonly UserPreset[],
    latestState: Extract<PresetStorageReadResult, { readonly status: 'ok' | 'empty' }>,
  ) => PresetMutationResult;
  readonly nowIso?: string;
  readonly deps?: PresetRepositoryDeps;
}): Promise<PresetWriteResult> {
  return await runWithLock(async () => {
    const storageRes = resolveStorage(options.deps);
    if (!storageRes.ok) {
      return {
        ok: false,
        code: 'STORAGE_ACCESS_DENIED',
        phase: 'read',
        message: storageRes.message,
      };
    }

    const latest = readPresetStorage(options.deps);
    if (latest.status === 'unavailable') {
      return {
        ok: false,
        code: 'STORAGE_ACCESS_DENIED',
        phase: 'read',
        message: latest.message,
        latestState: latest,
      };
    }
    if (latest.status === 'future-version') {
      return {
        ok: false,
        code: 'FUTURE_VERSION_PROTECTED',
        phase: 'read',
        message: `未対応の将来バージョン（version: ${latest.detectedVersion}）が検出されているため保存できません。`,
        latestState: latest,
      };
    }
    if (latest.status === 'corrupted' || latest.status === 'primary-missing-with-backup') {
      return {
        ok: false,
        code: 'STORAGE_CORRUPTED',
        phase: 'read',
        message:
          '保存データが破損または未復旧のため保存できません。先にバックアップ復元または明示的な初期化を行ってください。',
        latestState: latest,
      };
    }

    if (
      latest.rawPrimary !== options.expectedSnapshot.rawPrimary ||
      latest.rawBackup !== options.expectedSnapshot.rawBackup ||
      latest.document.revision !== options.expectedSnapshot.revision
    ) {
      return {
        ok: false,
        code: 'STORAGE_CONFLICT',
        phase: 'read',
        message:
          '他のタブまたは外部操作によってプリセットデータが更新されました。最新状態を確認のうえ再実行してください。',
        latestState: latest,
      };
    }

    const mutated = options.mutate(latest.document.presets, latest);
    if (!mutated.ok) {
      return {
        ok: false,
        code: mutated.code,
        phase: 'validate',
        message: mutated.message,
        ...(mutated.issues === undefined ? {} : { issues: mutated.issues }),
        latestState: latest,
      };
    }

    const updatedAt = options.nowIso ?? new Date().toISOString();
    const nextRevision = latest.document.revision + 1;
    const validated = validateUserPresetsForSave(mutated.nextPresets, nextRevision, updatedAt);
    if (!validated.ok) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        phase: 'validate',
        message: validated.issues[0]?.message ?? '保存候補のプリセットデータ検証に失敗しました。',
        issues: validated.issues,
        latestState: latest,
      };
    }

    const nextDocument: StoredPresetDocument = {
      format: PRESET_STORAGE_FORMAT,
      version: PRESET_STORAGE_VERSION,
      revision: nextRevision,
      updatedAt,
      presets: validated.presets,
    };

    let nextRawPrimary: string;
    try {
      nextRawPrimary = JSON.stringify(nextDocument);
    } catch (caught: unknown) {
      return {
        ok: false,
        code: 'WRITE_FAILED',
        phase: 'validate',
        message: `プリセットのシリアライズに失敗しました: ${caught instanceof Error ? caught.message : String(caught)}`,
        latestState: latest,
      };
    }

    // Step 1: Write 1-generation backup of the prior valid primary snapshot first.
    let nextRawBackup = latest.rawBackup;
    if (latest.rawPrimary !== null) {
      try {
        storageRes.storage.setItem(PRESET_BACKUP_KEY, latest.rawPrimary);
        nextRawBackup = latest.rawPrimary;
      } catch (caught: unknown) {
        const classified = classifyStorageError(caught);
        return {
          ok: false,
          code: classified.code,
          phase: 'backup',
          message: `バックアップの保存に失敗したため既存データを維持しました。${classified.message}`,
          latestState: latest,
        };
      }
    }

    // Step 2: Write primary key.
    try {
      storageRes.storage.setItem(PRESET_STORAGE_KEY, nextRawPrimary);
    } catch (caught: unknown) {
      const classified = classifyStorageError(caught);
      return {
        ok: false,
        code: classified.code,
        phase: 'primary',
        message: `プリセットの保存に失敗したため直前の確定状態を維持しました。${classified.message}`,
        latestState: latest,
      };
    }

    return {
      ok: true,
      document: nextDocument,
      rawPrimary: nextRawPrimary,
      rawBackup: nextRawBackup,
      warningsByPresetId: validated.warningsByPresetId,
    };
  }, options.deps);
}

/**
 * Restores the primary storage key from a validated backup under the same
 * exclusive lock and raw-snapshot conflict checks used for normal saves.
 */
export async function restoreFromBackup(options: {
  readonly expectedSnapshot: StorageRawSnapshot;
  readonly nowIso?: string;
  readonly deps?: PresetRepositoryDeps;
}): Promise<PresetWriteResult> {
  return await runWithLock(async () => {
    const storageRes = resolveStorage(options.deps);
    if (!storageRes.ok) {
      return {
        ok: false,
        code: 'STORAGE_ACCESS_DENIED',
        phase: 'read',
        message: storageRes.message,
      };
    }

    const latest = readPresetStorage(options.deps);
    if (latest.status === 'unavailable') {
      return {
        ok: false,
        code: 'STORAGE_ACCESS_DENIED',
        phase: 'read',
        message: latest.message,
        latestState: latest,
      };
    }
    if (latest.status === 'future-version') {
      return {
        ok: false,
        code: 'FUTURE_VERSION_PROTECTED',
        phase: 'read',
        message: `未対応の将来バージョン（version: ${latest.detectedVersion}）が検出されているため復元できません。`,
        latestState: latest,
      };
    }

    if (
      latest.rawPrimary !== options.expectedSnapshot.rawPrimary ||
      latest.rawBackup !== options.expectedSnapshot.rawBackup
    ) {
      return {
        ok: false,
        code: 'STORAGE_CONFLICT',
        phase: 'read',
        message:
          '復旧確認後に他のタブで保存データが更新されたため、復元を中止しました。最新状態を確認して再試行してください。',
        latestState: latest,
      };
    }

    const backupDoc =
      latest.status === 'primary-missing-with-backup'
        ? latest.recoverableBackup
        : latest.status === 'corrupted'
          ? latest.recoverableBackup
          : null;

    if (backupDoc === null) {
      return {
        ok: false,
        code: 'NO_BACKUP_AVAILABLE',
        phase: 'read',
        message: '復元可能な正常バックアップが見つかりませんでした。',
        latestState: latest,
      };
    }

    const updatedAt = options.nowIso ?? new Date().toISOString();
    const nextRevision = backupDoc.revision + 1;
    const validated = validateUserPresetsForSave(backupDoc.presets, nextRevision, updatedAt);
    if (!validated.ok) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        phase: 'validate',
        message: validated.issues[0]?.message ?? 'バックアップデータの再検証に失敗しました。',
        issues: validated.issues,
        latestState: latest,
      };
    }

    const restoredDocument: StoredPresetDocument = {
      format: PRESET_STORAGE_FORMAT,
      version: PRESET_STORAGE_VERSION,
      revision: nextRevision,
      updatedAt,
      presets: validated.presets,
    };

    const nextRawPrimary = JSON.stringify(restoredDocument);
    try {
      storageRes.storage.setItem(PRESET_STORAGE_KEY, nextRawPrimary);
    } catch (caught: unknown) {
      const classified = classifyStorageError(caught);
      return {
        ok: false,
        code: classified.code,
        phase: 'primary',
        message: `バックアップからの復元に失敗しました。${classified.message}`,
        latestState: latest,
      };
    }

    return {
      ok: true,
      document: restoredDocument,
      rawPrimary: nextRawPrimary,
      rawBackup: latest.rawBackup,
      warningsByPresetId: validated.warningsByPresetId,
    };
  }, options.deps);
}

/**
 * Explicitly resets corrupted (or primary-missing-with-backup) storage to an
 * empty v1 document under the same exclusive lock and raw-snapshot conflict
 * checks. Refuses to overwrite future-version data.
 */
export async function resetCorruptedStorage(options: {
  readonly expectedSnapshot: StorageRawSnapshot;
  readonly nowIso?: string;
  readonly deps?: PresetRepositoryDeps;
}): Promise<PresetWriteResult> {
  return await runWithLock(async () => {
    const storageRes = resolveStorage(options.deps);
    if (!storageRes.ok) {
      return {
        ok: false,
        code: 'STORAGE_ACCESS_DENIED',
        phase: 'read',
        message: storageRes.message,
      };
    }

    const latest = readPresetStorage(options.deps);
    if (latest.status === 'unavailable') {
      return {
        ok: false,
        code: 'STORAGE_ACCESS_DENIED',
        phase: 'read',
        message: latest.message,
        latestState: latest,
      };
    }
    if (latest.status === 'future-version') {
      return {
        ok: false,
        code: 'FUTURE_VERSION_PROTECTED',
        phase: 'read',
        message: `未対応の将来バージョン（version: ${latest.detectedVersion}）が検出されているため初期化できません。`,
        latestState: latest,
      };
    }

    if (
      latest.rawPrimary !== options.expectedSnapshot.rawPrimary ||
      latest.rawBackup !== options.expectedSnapshot.rawBackup
    ) {
      return {
        ok: false,
        code: 'STORAGE_CONFLICT',
        phase: 'read',
        message:
          '初期化確認後に他のタブで保存データが更新されたため、初期化を中止しました。最新状態を確認して再試行してください。',
        latestState: latest,
      };
    }

    if (latest.status !== 'corrupted' && latest.status !== 'primary-missing-with-backup') {
      return {
        ok: false,
        code: 'STORAGE_CONFLICT',
        phase: 'read',
        message: '保存データはすでに正常な状態です。初期化を中止しました。',
        latestState: latest,
      };
    }

    const updatedAt = options.nowIso ?? new Date().toISOString();
    const freshDocument: StoredPresetDocument = {
      format: PRESET_STORAGE_FORMAT,
      version: PRESET_STORAGE_VERSION,
      revision: 1,
      updatedAt,
      presets: [],
    };
    const nextRawPrimary = JSON.stringify(freshDocument);

    try {
      storageRes.storage.setItem(PRESET_STORAGE_KEY, nextRawPrimary);
    } catch (caught: unknown) {
      const classified = classifyStorageError(caught);
      return {
        ok: false,
        code: classified.code,
        phase: 'primary',
        message: `ストレージの初期化に失敗しました。${classified.message}`,
        latestState: latest,
      };
    }

    let nextRawBackup: string | null = latest.rawBackup;
    try {
      storageRes.storage.removeItem(PRESET_BACKUP_KEY);
      nextRawBackup = null;
    } catch {
      // Primary is already clean v1; keep best-effort backup state if remove fails.
    }

    return {
      ok: true,
      document: freshDocument,
      rawPrimary: nextRawPrimary,
      rawBackup: nextRawBackup,
      warningsByPresetId: {},
    };
  }, options.deps);
}

export function subscribePresetStorageChanges(onExternalChange: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const handleStorage = (event: StorageEvent): void => {
    if (event.key === null || event.key === PRESET_STORAGE_KEY || event.key === PRESET_BACKUP_KEY) {
      onExternalChange();
    }
  };
  const handleVisibility = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      onExternalChange();
    }
  };

  window.addEventListener('storage', handleStorage);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }

  return () => {
    window.removeEventListener('storage', handleStorage);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
  };
}
