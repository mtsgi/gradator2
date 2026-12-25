import {
  validateGradient,
  type Gradient,
  type GradientKind,
  type GradientValidationWarning,
} from '@gradator/core';
import {
  computed,
  getCurrentScope,
  onScopeDispose,
  readonly,
  ref,
  shallowRef,
  type ComputedRef,
} from 'vue';
import { BUILTIN_PRESETS } from '../lib/builtin-presets.ts';
import {
  commitPresetMutation,
  getRawSnapshotFromReadResult,
  readPresetStorage,
  resetCorruptedStorage,
  restoreFromBackup,
  subscribePresetStorageChanges,
  type PresetRepositoryDeps,
  type PresetStorageReadResult,
  type PresetWriteResult,
  type StorageRawSnapshot,
} from '../lib/preset-repository.ts';
import {
  MAX_PRESET_NAME_LENGTH,
  cloneGradient,
  cloneUserPreset,
  generateUserPresetId,
  isSameGradient,
  isSameUserPresetRecord,
  validatePresetNameInput,
  type BuiltinPreset,
  type UserPreset,
} from '../lib/preset-schema.ts';
import {
  applyPresetImportPlan,
  buildPresetExportFilename,
  planPresetImport,
  serializePresetExport,
  triggerTextFileDownload,
  type ImportConflictResolution,
  type PresetImportPlan,
} from '../lib/preset-transfer.ts';
import type { GradientStateOperationResult } from './useGradientState.ts';

export type PresetCatalogTab = 'builtin' | 'user';
export type PresetKindFilter = 'all' | GradientKind;
export type PresetSortOrder = 'updated-desc' | 'updated-asc';

export type ActivePresetLink =
  | { readonly source: 'none' }
  | { readonly source: 'builtin'; readonly id: string; readonly name: string }
  | {
      readonly source: 'user';
      readonly id: string;
      readonly name: string;
      readonly loadedPreset: UserPreset;
    };

export type PresetLoadTarget =
  | { readonly source: 'builtin'; readonly preset: BuiltinPreset }
  | { readonly source: 'user'; readonly preset: UserPreset }
  | { readonly source: 'css-import'; readonly gradient: Gradient; readonly label?: string };

export interface OverwriteConflictState {
  readonly targetId: string;
  readonly externalPreset: UserPreset;
  readonly isStaleReconfirm: boolean;
  readonly forPendingLoad: boolean;
}

export interface PresetActionFailure {
  readonly ok: false;
  readonly code:
    | 'INVALID_NAME'
    | 'INVALID_GRADIENT'
    | 'NOT_FOUND'
    | 'SOURCE_DELETED'
    | 'EXTERNAL_MODIFIED'
    | 'STORAGE_CONFLICT'
    | 'QUOTA_EXCEEDED'
    | 'STORAGE_ACCESS_DENIED'
    | 'FUTURE_VERSION_PROTECTED'
    | 'STORAGE_CORRUPTED'
    | 'VALIDATION_ERROR'
    | 'UNRESOLVED_CONFLICTS'
    | 'WRITE_FAILED'
    | 'NO_BACKUP_AVAILABLE';
  readonly message: string;
  readonly externalPreset?: UserPreset;
}

export interface PresetSaveSuccess {
  readonly ok: true;
  readonly preset: UserPreset;
}

export type PresetSaveResult = PresetSaveSuccess | PresetActionFailure;

export type PresetLoadRequestResult =
  | { readonly ok: true; readonly status: 'loaded' }
  | { readonly ok: true; readonly status: 'needs-confirmation' }
  | PresetActionFailure;

export type PresetSimpleResult = { readonly ok: true } | PresetActionFailure;

export type PresetImportCommitResult =
  | {
      readonly ok: true;
      readonly summary: {
        readonly added: number;
        readonly overwritten: number;
        readonly skippedIdentical: number;
        readonly skippedConflict: number;
      };
    }
  | PresetActionFailure;

export interface UsePresetStateOptions {
  readonly gradient: ComputedRef<Gradient>;
  readonly replaceGradient: (
    nextGradient: Gradient,
    options?: { readonly reason?: string },
  ) => GradientStateOperationResult;
  readonly beforeCommitEdit?: () => void;
  readonly afterReplaceGradient?: () => void;
  readonly repositoryDeps?: PresetRepositoryDeps;
  readonly nowProvider?: () => string;
}

function buildDuplicateName(sourceName: string): string {
  const suffix = ' (コピー)';
  const baseMax = Math.max(1, MAX_PRESET_NAME_LENGTH - suffix.length);
  const trimmedBase = sourceName.trim().slice(0, baseMax);
  return `${trimmedBase}${suffix}`;
}

export function usePresetState(options: UsePresetStateOptions) {
  const getNowIso = (): string => options.nowProvider?.() ?? new Date().toISOString();

  const storageState = shallowRef<PresetStorageReadResult>(
    readPresetStorage(options.repositoryDeps),
  );
  const userPresets = shallowRef<readonly UserPreset[]>(extractPresets(storageState.value));
  const warningsByPresetId = shallowRef<
    Readonly<Record<string, readonly GradientValidationWarning[]>>
  >(extractWarnings(storageState.value));

  const catalogTab = ref<PresetCatalogTab>('builtin');
  const searchQuery = ref('');
  const kindFilter = ref<PresetKindFilter>('all');
  const favoritesOnly = ref(false);
  const sortOrder = ref<PresetSortOrder>('updated-desc');

  const activePresetLink = shallowRef<ActivePresetLink>({ source: 'none' });
  const baselineGradient = shallowRef<Gradient>(cloneGradient(options.gradient.value));
  const unsavedExternal = ref(false);
  const activeSourceNotice = ref<'none' | 'deleted' | 'modified-externally'>('none');

  const pendingLoadRequest = shallowRef<PresetLoadTarget | null>(null);
  const overwriteConflict = shallowRef<OverwriteConflictState | null>(null);
  const lastWriteError = shallowRef<{
    readonly code: string;
    readonly message: string;
    readonly retryable: boolean;
  } | null>(null);
  const externalSyncMessage = ref<string | null>(null);
  const statusToast = ref<string | null>(null);

  function extractPresets(state: PresetStorageReadResult): readonly UserPreset[] {
    if (state.status === 'ok' || state.status === 'empty') {
      return state.document.presets;
    }
    if (state.status === 'future-version' && state.readablePrimaryDocument !== null) {
      return state.readablePrimaryDocument.presets;
    }
    return [];
  }

  function extractWarnings(
    state: PresetStorageReadResult,
  ): Readonly<Record<string, readonly GradientValidationWarning[]>> {
    if (state.status === 'ok' || state.status === 'empty' || state.status === 'future-version') {
      return state.warningsByPresetId;
    }
    return {};
  }

  function applyStorageReadState(nextState: PresetStorageReadResult, isExternal: boolean): void {
    const prevRawPrimary = storageState.value.rawPrimary;
    const prevRawBackup = storageState.value.rawBackup;
    const changed =
      prevRawPrimary !== nextState.rawPrimary ||
      prevRawBackup !== nextState.rawBackup ||
      storageState.value.status !== nextState.status;

    storageState.value = nextState;
    userPresets.value = extractPresets(nextState);
    warningsByPresetId.value = extractWarnings(nextState);

    if (changed && isExternal) {
      externalSyncMessage.value =
        '他のタブでのプリセット変更を反映しました（編集中のキャンバス内容は維持しています）。';
    }

    reconcileActivePresetLinkWithList();
  }

  function reconcileActivePresetLinkWithList(): void {
    const link = activePresetLink.value;
    if (link.source !== 'user') {
      return;
    }
    if (storageState.value.status !== 'ok' && storageState.value.status !== 'empty') {
      return;
    }
    const live = userPresets.value.find((item) => item.id === link.id);
    if (!live) {
      // Unlink permanently while preserving the canvas model and marking unsaved,
      // preventing silent re-association if the same preset ID is re-imported later.
      activePresetLink.value = { source: 'none' };
      activeSourceNotice.value = 'deleted';
      unsavedExternal.value = true;
      overwriteConflict.value = null;
      return;
    }
    if (!isSameUserPresetRecord(live, link.loadedPreset)) {
      activeSourceNotice.value = 'modified-externally';
      return;
    }
    activeSourceNotice.value = 'none';
  }

  function applyWriteSuccess(writeRes: Extract<PresetWriteResult, { readonly ok: true }>): void {
    storageState.value = {
      status: 'ok',
      rawPrimary: writeRes.rawPrimary,
      rawBackup: writeRes.rawBackup,
      document: writeRes.document,
      warningsByPresetId: writeRes.warningsByPresetId,
      hasValidBackup: writeRes.rawBackup !== null,
    };
    userPresets.value = writeRes.document.presets;
    warningsByPresetId.value = writeRes.warningsByPresetId;
    lastWriteError.value = null;
    externalSyncMessage.value = null;
  }

  function handleWriteFailure(
    writeRes: Extract<PresetWriteResult, { readonly ok: false }>,
  ): PresetActionFailure {
    if (writeRes.latestState !== undefined) {
      applyStorageReadState(writeRes.latestState, false);
    }
    const retryable =
      writeRes.code === 'QUOTA_EXCEEDED' ||
      writeRes.code === 'WRITE_FAILED' ||
      writeRes.code === 'STORAGE_CONFLICT';
    lastWriteError.value = {
      code: writeRes.code,
      message: writeRes.message,
      retryable,
    };
    return {
      ok: false,
      code: writeRes.code === 'PRESET_CONFLICT' ? 'EXTERNAL_MODIFIED' : writeRes.code,
      message: writeRes.message,
    };
  }

  const storageSnapshot = computed<StorageRawSnapshot>(() =>
    getRawSnapshotFromReadResult(storageState.value),
  );
  const storageStatus = computed(() => storageState.value.status);
  const canPersist = computed(
    () => storageState.value.status === 'ok' || storageState.value.status === 'empty',
  );

  const liveActiveUserPreset = computed<UserPreset | null>(() => {
    const link = activePresetLink.value;
    if (link.source !== 'user') {
      return null;
    }
    return userPresets.value.find((item) => item.id === link.id) ?? null;
  });

  const isActiveSourceDeleted = computed<boolean>(() => {
    if (activeSourceNotice.value === 'deleted') {
      return true;
    }
    const link = activePresetLink.value;
    if (link.source !== 'user') {
      return false;
    }
    return (
      (storageState.value.status === 'ok' || storageState.value.status === 'empty') &&
      liveActiveUserPreset.value === null
    );
  });

  const activeExternalModification = computed<UserPreset | null>(() => {
    const link = activePresetLink.value;
    if (link.source !== 'user') {
      return null;
    }
    const live = liveActiveUserPreset.value;
    if (!live) {
      return null;
    }
    return isSameUserPresetRecord(live, link.loadedPreset) ? null : live;
  });

  const hasUnsavedChanges = computed<boolean>(
    () => unsavedExternal.value || !isSameGradient(options.gradient.value, baselineGradient.value),
  );

  const canOverwriteActive = computed<boolean>(
    () =>
      activePresetLink.value.source === 'user' && !isActiveSourceDeleted.value && canPersist.value,
  );

  const filteredBuiltinPresets = computed<readonly BuiltinPreset[]>(() => {
    const q = searchQuery.value.trim().toLowerCase();
    const kind = kindFilter.value;
    return BUILTIN_PRESETS.filter((preset) => {
      if (kind !== 'all' && preset.gradient.kind !== kind) {
        return false;
      }
      if (q.length > 0 && !preset.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  });

  const filteredUserPresets = computed<readonly UserPreset[]>(() => {
    const q = searchQuery.value.trim().toLowerCase();
    const kind = kindFilter.value;
    const favOnly = favoritesOnly.value;
    const order = sortOrder.value;

    const list = userPresets.value.filter((preset) => {
      if (kind !== 'all' && preset.gradient.kind !== kind) {
        return false;
      }
      if (favOnly && !preset.favorite) {
        return false;
      }
      if (q.length > 0 && !preset.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      const timeA = Date.parse(a.updatedAt);
      const timeB = Date.parse(b.updatedAt);
      const diff = order === 'updated-desc' ? timeB - timeA : timeA - timeB;
      if (diff !== 0) {
        return diff;
      }
      return a.id.localeCompare(b.id);
    });
  });

  function refreshFromStorage(refreshOptions?: {
    readonly isExternal?: boolean;
  }): PresetStorageReadResult {
    const next = readPresetStorage(options.repositoryDeps);
    applyStorageReadState(next, refreshOptions?.isExternal ?? false);
    return next;
  }

  function clearLastWriteError(): void {
    lastWriteError.value = null;
  }

  function dismissExternalSyncMessage(): void {
    externalSyncMessage.value = null;
  }

  function dismissOverwriteConflict(): void {
    overwriteConflict.value = null;
  }

  function clearStatusToast(): void {
    statusToast.value = null;
  }

  function getLoadTargetGradient(target: PresetLoadTarget): Gradient {
    return target.source === 'css-import' ? target.gradient : target.preset.gradient;
  }

  function executeAtomicLoad(target: PresetLoadTarget): PresetLoadRequestResult {
    const replaceRes = options.replaceGradient(getLoadTargetGradient(target), {
      reason: `load-${target.source}`,
    });
    if (!replaceRes.ok) {
      return {
        ok: false,
        code: 'INVALID_GRADIENT',
        message: replaceRes.error.message,
      };
    }

    options.afterReplaceGradient?.();

    if (target.source === 'builtin') {
      activePresetLink.value = {
        source: 'builtin',
        id: target.preset.id,
        name: target.preset.name,
      };
      baselineGradient.value = cloneGradient(replaceRes.gradient);
      unsavedExternal.value = false;
      activeSourceNotice.value = 'none';
    } else if (target.source === 'user') {
      const snapshot = cloneUserPreset(target.preset);
      activePresetLink.value = {
        source: 'user',
        id: snapshot.id,
        name: snapshot.name,
        loadedPreset: snapshot,
      };
      baselineGradient.value = cloneGradient(replaceRes.gradient);
      unsavedExternal.value = false;
      activeSourceNotice.value = 'none';
    } else {
      // Opened from CSS Import: unsaved new edit subject to Q5 protection
      activePresetLink.value = { source: 'none' };
      baselineGradient.value = cloneGradient(replaceRes.gradient);
      unsavedExternal.value = true;
      activeSourceNotice.value = 'none';
    }

    overwriteConflict.value = null;
    pendingLoadRequest.value = null;
    return { ok: true, status: 'loaded' };
  }

  /**
   * Entry point for loading a built-in preset, user preset, or CSS-imported
   * gradient into the editor.
   *
   * 1. Pre-validates the target gradient BEFORE touching pending edits or editor state.
   * 2. Flushes pending live edits / HEX inputs safely.
   * 3. Loads immediately if clean; opens Q5 unsaved confirmation if dirty.
   */
  function requestLoad(target: PresetLoadTarget): PresetLoadRequestResult {
    const preValidation = validateGradient(getLoadTargetGradient(target));
    if (!preValidation.valid) {
      return {
        ok: false,
        code: 'INVALID_GRADIENT',
        message:
          preValidation.errors[0]?.message ??
          '読み込み対象のグラデーションが無効なため読み込みを中止しました。',
      };
    }

    options.beforeCommitEdit?.();

    if (!hasUnsavedChanges.value) {
      return executeAtomicLoad(target);
    }

    pendingLoadRequest.value = target;
    return { ok: true, status: 'needs-confirmation' };
  }

  function cancelPendingLoad(): void {
    pendingLoadRequest.value = null;
    overwriteConflict.value = null;
  }

  function confirmLoadDiscard(): PresetLoadRequestResult {
    const target = pendingLoadRequest.value;
    if (target === null) {
      return { ok: true, status: 'loaded' };
    }
    options.beforeCommitEdit?.();
    return executeAtomicLoad(target);
  }

  async function saveAsNewPreset(rawName: string): Promise<PresetSaveResult> {
    const nameCheck = validatePresetNameInput(rawName);
    if (!nameCheck.ok) {
      return { ok: false, code: 'INVALID_NAME', message: nameCheck.message };
    }

    options.beforeCommitEdit?.();
    const gradientSnapshot = cloneGradient(options.gradient.value);
    const now = getNowIso();
    let createdPreset: UserPreset | null = null;

    const writeRes = await commitPresetMutation({
      expectedSnapshot: storageSnapshot.value,
      nowIso: now,
      deps: options.repositoryDeps,
      mutate: (currentPresets) => {
        const existingIds = new Set(currentPresets.map((item) => item.id));
        const newPreset: UserPreset = {
          id: generateUserPresetId(existingIds),
          name: nameCheck.name,
          gradient: gradientSnapshot,
          createdAt: now,
          updatedAt: now,
          favorite: false,
        };
        createdPreset = newPreset;
        return {
          ok: true,
          nextPresets: [...currentPresets, newPreset],
        };
      },
    });

    if (!writeRes.ok) {
      return handleWriteFailure(writeRes);
    }

    applyWriteSuccess(writeRes);
    const saved = cloneUserPreset(createdPreset!);
    activePresetLink.value = {
      source: 'user',
      id: saved.id,
      name: saved.name,
      loadedPreset: saved,
    };
    baselineGradient.value = cloneGradient(saved.gradient);
    unsavedExternal.value = false;
    activeSourceNotice.value = 'none';
    overwriteConflict.value = null;
    catalogTab.value = 'user';
    statusToast.value = `「${saved.name}」を保存しました。`;
    return { ok: true, preset: saved };
  }

  /**
   * Saves an external gradient (e.g. from CSS Import) as a new user preset
   * WITHOUT altering the current editor canvas, selection, or baseline.
   */
  async function saveGradientAsNewPreset(
    rawName: string,
    targetGradient: Gradient,
  ): Promise<PresetSaveResult> {
    const nameCheck = validatePresetNameInput(rawName);
    if (!nameCheck.ok) {
      return { ok: false, code: 'INVALID_NAME', message: nameCheck.message };
    }
    const validation = validateGradient(targetGradient);
    if (!validation.valid) {
      return {
        ok: false,
        code: 'INVALID_GRADIENT',
        message: validation.errors[0]?.message ?? '無効なグラデーションのため保存できません。',
      };
    }

    const gradientSnapshot = cloneGradient(targetGradient);
    const now = getNowIso();
    let createdPreset: UserPreset | null = null;

    const writeRes = await commitPresetMutation({
      expectedSnapshot: storageSnapshot.value,
      nowIso: now,
      deps: options.repositoryDeps,
      mutate: (currentPresets) => {
        const existingIds = new Set(currentPresets.map((item) => item.id));
        const newPreset: UserPreset = {
          id: generateUserPresetId(existingIds),
          name: nameCheck.name,
          gradient: gradientSnapshot,
          createdAt: now,
          updatedAt: now,
          favorite: false,
        };
        createdPreset = newPreset;
        return {
          ok: true,
          nextPresets: [...currentPresets, newPreset],
        };
      },
    });

    if (!writeRes.ok) {
      return handleWriteFailure(writeRes);
    }

    applyWriteSuccess(writeRes);
    const saved = cloneUserPreset(createdPreset!);
    catalogTab.value = 'user';
    statusToast.value = `「${saved.name}」をプリセットに保存しました。`;
    return { ok: true, preset: saved };
  }

  /**
   * Explicitly overwrites the currently linked user preset.
   * Re-verifies existence AND full `UserPreset` record equality inside the
   * exclusive lock right before writing, detecting favorite toggles,
   * same-timestamp updates, and JSON import overwrites.
   */
  async function overwriteActivePreset(overwriteOptions?: {
    readonly confirmedExternalSnapshot?: UserPreset;
    readonly forPendingLoad?: boolean;
  }): Promise<PresetSaveResult> {
    const link = activePresetLink.value;
    if (link.source !== 'user') {
      return {
        ok: false,
        code: 'NOT_FOUND',
        message: '上書き対象のユーザープリセットが関連付けられていません。別名保存してください。',
      };
    }

    options.beforeCommitEdit?.();
    const gradientSnapshot = cloneGradient(options.gradient.value);
    const expectedRecord = overwriteOptions?.confirmedExternalSnapshot ?? link.loadedPreset;
    const isConfirmedRetry = overwriteOptions?.confirmedExternalSnapshot !== undefined;
    const now = getNowIso();

    let savedPreset: UserPreset | null = null;
    let conflictKind: 'deleted' | 'modified' | null = null;
    let detectedExternalPreset: UserPreset | null = null;

    // For confirmed retries, refresh snapshot first? No — let commitPresetMutation check live storage inside the lock!
    // If storage snapshot changed externally since load, we STILL want to distinguish:
    //  - Other presets changed (unrelated to targetId) vs targetId itself modified/deleted!
    // Therefore when `confirmedExternalSnapshot` is provided or on normal overwrite, we pass the current snapshot;
    // if STORAGE_CONFLICT happens, we re-read and inspect whether targetId was deleted or modified!
    const writeRes = await commitPresetMutation({
      expectedSnapshot: storageSnapshot.value,
      nowIso: now,
      deps: options.repositoryDeps,
      mutate: (currentPresets) => {
        const targetIndex = currentPresets.findIndex((item) => item.id === link.id);
        if (targetIndex === -1) {
          conflictKind = 'deleted';
          return {
            ok: false,
            code: 'PRESET_CONFLICT',
            message: '保存元のプリセットは削除されています。別名保存してください。',
          };
        }

        const existing = currentPresets[targetIndex];
        if (!isSameUserPresetRecord(existing, expectedRecord)) {
          conflictKind = 'modified';
          detectedExternalPreset = cloneUserPreset(existing);
          return {
            ok: false,
            code: 'PRESET_CONFLICT',
            message:
              '保存元のプリセットが外部で変更されています。最新の保存内容を確認したうえで上書きするか、別名保存してください。',
          };
        }

        const updated: UserPreset = {
          id: existing.id,
          name: existing.name,
          gradient: gradientSnapshot,
          createdAt: existing.createdAt,
          updatedAt: now,
          favorite: existing.favorite,
        };
        savedPreset = updated;

        const nextPresets = [...currentPresets];
        nextPresets[targetIndex] = updated;
        return { ok: true, nextPresets };
      },
    });

    if (!writeRes.ok) {
      // If STORAGE_CONFLICT occurred before mutate ran (another tab wrote to localStorage),
      // inspect the refreshed latestState to provide accurate conflict guidance!
      if (writeRes.code === 'STORAGE_CONFLICT' && writeRes.latestState !== undefined) {
        applyStorageReadState(writeRes.latestState, false);
        const refreshed = userPresets.value.find((item) => item.id === link.id);
        if (!refreshed) {
          activePresetLink.value = { source: 'none' };
          activeSourceNotice.value = 'deleted';
          unsavedExternal.value = true;
          overwriteConflict.value = null;
          return {
            ok: false,
            code: 'SOURCE_DELETED',
            message: '保存元のプリセットが他タブ等で削除されました。別名保存してください。',
          };
        }
        if (!isSameUserPresetRecord(refreshed, expectedRecord)) {
          const snapshot = cloneUserPreset(refreshed);
          overwriteConflict.value = {
            targetId: link.id,
            externalPreset: snapshot,
            isStaleReconfirm: isConfirmedRetry,
            forPendingLoad: overwriteOptions?.forPendingLoad ?? false,
          };
          return {
            ok: false,
            code: 'EXTERNAL_MODIFIED',
            message: isConfirmedRetry
              ? '再確認後にさらに別の変更が検出されました。最新の内容で再確認してください。'
              : '保存元のプリセットが他タブ等で変更されました。上書きを続けるか別名保存してください。',
            externalPreset: snapshot,
          };
        }
        // Unrelated preset changed in another tab -> surface STORAGE_CONFLICT so user can retry safely
        return handleWriteFailure(writeRes);
      }

      if (conflictKind === 'deleted') {
        activePresetLink.value = { source: 'none' };
        activeSourceNotice.value = 'deleted';
        unsavedExternal.value = true;
        overwriteConflict.value = null;
        return {
          ok: false,
          code: 'SOURCE_DELETED',
          message: '保存元のプリセットは削除されています。別名保存してください。',
        };
      }

      if (conflictKind === 'modified' && detectedExternalPreset !== null) {
        const snapshot = detectedExternalPreset;
        overwriteConflict.value = {
          targetId: link.id,
          externalPreset: snapshot,
          isStaleReconfirm: isConfirmedRetry,
          forPendingLoad: overwriteOptions?.forPendingLoad ?? false,
        };
        return {
          ok: false,
          code: 'EXTERNAL_MODIFIED',
          message: isConfirmedRetry
            ? '再確認後にさらに別の変更が検出されました。最新の内容で再確認してください。'
            : '保存元のプリセットが外部で変更されています。上書きを続けるか別名保存してください。',
          externalPreset: snapshot,
        };
      }

      return handleWriteFailure(writeRes);
    }

    applyWriteSuccess(writeRes);
    const saved = cloneUserPreset(savedPreset!);
    activePresetLink.value = {
      source: 'user',
      id: saved.id,
      name: saved.name,
      loadedPreset: saved,
    };
    baselineGradient.value = cloneGradient(saved.gradient);
    unsavedExternal.value = false;
    activeSourceNotice.value = 'none';
    overwriteConflict.value = null;
    statusToast.value = `「${saved.name}」を上書き保存しました。`;
    return { ok: true, preset: saved };
  }

  async function confirmLoadSaveAndProceed(saveOptions: {
    readonly mode: 'overwrite' | 'save-as';
    readonly name?: string;
    readonly confirmedExternalSnapshot?: UserPreset;
  }): Promise<PresetLoadRequestResult> {
    const target = pendingLoadRequest.value;
    if (target === null) {
      return { ok: true, status: 'loaded' };
    }

    const saveResult =
      saveOptions.mode === 'overwrite'
        ? await overwriteActivePreset({
            confirmedExternalSnapshot: saveOptions.confirmedExternalSnapshot,
            forPendingLoad: true,
          })
        : await saveAsNewPreset(saveOptions.name ?? '');

    if (!saveResult.ok) {
      // Q5: abort load on save failure and preserve editor state
      return saveResult;
    }

    return executeAtomicLoad(target);
  }

  async function duplicatePreset(presetId: string): Promise<PresetSaveResult> {
    const now = getNowIso();
    let createdPreset: UserPreset | null = null;
    let notFound = false;

    const writeRes = await commitPresetMutation({
      expectedSnapshot: storageSnapshot.value,
      nowIso: now,
      deps: options.repositoryDeps,
      mutate: (currentPresets) => {
        const source = currentPresets.find((item) => item.id === presetId);
        if (!source) {
          notFound = true;
          return {
            ok: false,
            code: 'PRESET_CONFLICT',
            message: '複製元のプリセットが見つかりません。',
          };
        }
        const existingIds = new Set(currentPresets.map((item) => item.id));
        const copy: UserPreset = {
          id: generateUserPresetId(existingIds),
          name: buildDuplicateName(source.name),
          gradient: cloneGradient(source.gradient),
          createdAt: now,
          updatedAt: now,
          favorite: false,
        };
        createdPreset = copy;
        return {
          ok: true,
          nextPresets: [...currentPresets, copy],
        };
      },
    });

    if (!writeRes.ok) {
      if (notFound) {
        return { ok: false, code: 'NOT_FOUND', message: '複製元のプリセットが見つかりません。' };
      }
      return handleWriteFailure(writeRes);
    }

    applyWriteSuccess(writeRes);
    const saved = cloneUserPreset(createdPreset!);
    statusToast.value = `「${saved.name}」を作成しました。`;
    return { ok: true, preset: saved };
  }

  async function renamePreset(presetId: string, rawNextName: string): Promise<PresetSaveResult> {
    const nameCheck = validatePresetNameInput(rawNextName);
    if (!nameCheck.ok) {
      return { ok: false, code: 'INVALID_NAME', message: nameCheck.message };
    }

    const now = getNowIso();
    let updatedPreset: UserPreset | null = null;
    let priorPreset: UserPreset | null = null;
    let notFound = false;

    const writeRes = await commitPresetMutation({
      expectedSnapshot: storageSnapshot.value,
      nowIso: now,
      deps: options.repositoryDeps,
      mutate: (currentPresets) => {
        const idx = currentPresets.findIndex((item) => item.id === presetId);
        if (idx === -1) {
          notFound = true;
          return {
            ok: false,
            code: 'PRESET_CONFLICT',
            message: '名前変更対象のプリセットが見つかりません。',
          };
        }
        const existing = currentPresets[idx];
        priorPreset = cloneUserPreset(existing);
        const updated: UserPreset = {
          id: existing.id,
          name: nameCheck.name,
          gradient: cloneGradient(existing.gradient),
          createdAt: existing.createdAt,
          updatedAt: now,
          favorite: existing.favorite,
        };
        updatedPreset = updated;
        const nextPresets = [...currentPresets];
        nextPresets[idx] = updated;
        return { ok: true, nextPresets };
      },
    });

    if (!writeRes.ok) {
      if (notFound) {
        return {
          ok: false,
          code: 'NOT_FOUND',
          message: '名前変更対象のプリセットが見つかりません。',
        };
      }
      return handleWriteFailure(writeRes);
    }

    applyWriteSuccess(writeRes);
    const saved = cloneUserPreset(updatedPreset!);

    // If renaming the active linked preset and its prior state matched our loaded snapshot,
    // keep the link synchronized cleanly.
    const link = activePresetLink.value;
    if (
      link.source === 'user' &&
      link.id === saved.id &&
      priorPreset !== null &&
      isSameUserPresetRecord(priorPreset, link.loadedPreset)
    ) {
      activePresetLink.value = {
        source: 'user',
        id: saved.id,
        name: saved.name,
        loadedPreset: saved,
      };
      activeSourceNotice.value = 'none';
    } else {
      reconcileActivePresetLinkWithList();
    }

    statusToast.value = `プリセット名を「${saved.name}」に変更しました。`;
    return { ok: true, preset: saved };
  }

  /**
   * Toggles favorite state while preserving `updatedAt` unchanged so
   * updated-time sorting does not jump unexpectedly.
   */
  async function toggleFavoritePreset(presetId: string): Promise<PresetSaveResult> {
    const now = getNowIso();
    let updatedPreset: UserPreset | null = null;
    let priorPreset: UserPreset | null = null;
    let notFound = false;

    const writeRes = await commitPresetMutation({
      expectedSnapshot: storageSnapshot.value,
      nowIso: now,
      deps: options.repositoryDeps,
      mutate: (currentPresets) => {
        const idx = currentPresets.findIndex((item) => item.id === presetId);
        if (idx === -1) {
          notFound = true;
          return {
            ok: false,
            code: 'PRESET_CONFLICT',
            message: '対象のプリセットが見つかりません。',
          };
        }
        const existing = currentPresets[idx];
        priorPreset = cloneUserPreset(existing);
        const updated: UserPreset = {
          id: existing.id,
          name: existing.name,
          gradient: cloneGradient(existing.gradient),
          createdAt: existing.createdAt,
          updatedAt: existing.updatedAt, // Intentionally preserved on favorite toggle
          favorite: !existing.favorite,
        };
        updatedPreset = updated;
        const nextPresets = [...currentPresets];
        nextPresets[idx] = updated;
        return { ok: true, nextPresets };
      },
    });

    if (!writeRes.ok) {
      if (notFound) {
        return { ok: false, code: 'NOT_FOUND', message: '対象のプリセットが見つかりません。' };
      }
      return handleWriteFailure(writeRes);
    }

    applyWriteSuccess(writeRes);
    const saved = cloneUserPreset(updatedPreset!);

    const link = activePresetLink.value;
    if (
      link.source === 'user' &&
      link.id === saved.id &&
      priorPreset !== null &&
      isSameUserPresetRecord(priorPreset, link.loadedPreset)
    ) {
      activePresetLink.value = {
        source: 'user',
        id: saved.id,
        name: saved.name,
        loadedPreset: saved,
      };
      activeSourceNotice.value = 'none';
    } else {
      reconcileActivePresetLinkWithList();
    }

    return { ok: true, preset: saved };
  }

  async function deletePreset(
    presetId: string,
    deleteOptions?: { readonly expectedPreset?: UserPreset },
  ): Promise<PresetSimpleResult> {
    const now = getNowIso();
    let notFound = false;
    let modifiedExternal: UserPreset | null = null;
    let deletedName = '';

    const writeRes = await commitPresetMutation({
      expectedSnapshot: storageSnapshot.value,
      nowIso: now,
      deps: options.repositoryDeps,
      mutate: (currentPresets) => {
        const target = currentPresets.find((item) => item.id === presetId);
        if (!target) {
          notFound = true;
          return {
            ok: false,
            code: 'PRESET_CONFLICT',
            message: '削除対象のプリセットが見つかりません。',
          };
        }
        if (
          deleteOptions?.expectedPreset !== undefined &&
          !isSameUserPresetRecord(target, deleteOptions.expectedPreset)
        ) {
          modifiedExternal = cloneUserPreset(target);
          return {
            ok: false,
            code: 'PRESET_CONFLICT',
            message:
              '削除確認の表示後にプリセット内容が更新されたため、削除を中止しました。最新の内容を確認して再選択してください。',
          };
        }
        deletedName = target.name;
        return {
          ok: true,
          nextPresets: currentPresets.filter((item) => item.id !== presetId),
        };
      },
    });

    if (!writeRes.ok) {
      if (writeRes.code === 'STORAGE_CONFLICT' && writeRes.latestState !== undefined) {
        applyStorageReadState(writeRes.latestState, false);
        const refreshed = userPresets.value.find((item) => item.id === presetId);
        if (!refreshed) {
          return {
            ok: false,
            code: 'NOT_FOUND',
            message: '削除対象のプリセットはすでに他タブ等で削除されています。',
          };
        }
        if (
          deleteOptions?.expectedPreset !== undefined &&
          !isSameUserPresetRecord(refreshed, deleteOptions.expectedPreset)
        ) {
          return {
            ok: false,
            code: 'EXTERNAL_MODIFIED',
            message:
              '削除確認の表示後に他タブ等でプリセット内容が更新されたため、削除を中止しました。最新の内容を確認して再選択してください。',
            externalPreset: cloneUserPreset(refreshed),
          };
        }
        return handleWriteFailure(writeRes);
      }

      if (notFound) {
        return { ok: false, code: 'NOT_FOUND', message: '削除対象のプリセットが見つかりません。' };
      }
      if (modifiedExternal !== null) {
        return {
          ok: false,
          code: 'EXTERNAL_MODIFIED',
          message:
            '削除確認の表示後にプリセット内容が更新されたため、削除を中止しました。最新の内容を確認して再選択してください。',
          externalPreset: modifiedExternal,
        };
      }
      return handleWriteFailure(writeRes);
    }

    applyWriteSuccess(writeRes);

    // Q6: keep canvas content intact, unlink deleted ID so it can never be re-overwritten
    if (activePresetLink.value.source === 'user' && activePresetLink.value.id === presetId) {
      activePresetLink.value = { source: 'none' };
      activeSourceNotice.value = 'deleted';
      unsavedExternal.value = true;
      overwriteConflict.value = null;
    }

    statusToast.value = `「${deletedName}」を削除しました。`;
    return { ok: true };
  }

  function exportUserPresets(presetIds?: readonly string[]): {
    readonly ok: boolean;
    readonly count: number;
    readonly json?: string;
    readonly filename?: string;
  } {
    const targets =
      presetIds === undefined
        ? userPresets.value
        : userPresets.value.filter((preset) => presetIds.includes(preset.id));
    if (targets.length === 0) {
      return { ok: false, count: 0 };
    }
    const json = serializePresetExport(targets, getNowIso());
    const filename = buildPresetExportFilename(targets);
    triggerTextFileDownload(filename, json);
    statusToast.value = `${targets.length} 件のプリセットを JSON エクスポートしました。`;
    return { ok: true, count: targets.length, json, filename };
  }

  function exportCurrentDraftAsJson(name: string): {
    readonly ok: boolean;
    readonly json?: string;
    readonly filename?: string;
  } {
    const nameCheck = validatePresetNameInput(name);
    const safeName = nameCheck.ok ? nameCheck.name : 'Unsaved Gradient';
    const now = getNowIso();
    const draftPreset: UserPreset = {
      id: generateUserPresetId(),
      name: safeName,
      gradient: cloneGradient(options.gradient.value),
      createdAt: now,
      updatedAt: now,
      favorite: false,
    };
    const json = serializePresetExport([draftPreset], now);
    const filename = buildPresetExportFilename([draftPreset]);
    triggerTextFileDownload(filename, json);
    return { ok: true, json, filename };
  }

  function downloadRawStorageSnapshot(target: 'primary' | 'backup'): boolean {
    const raw = target === 'primary' ? storageState.value.rawPrimary : storageState.value.rawBackup;
    if (raw === null) {
      return false;
    }
    const filename =
      target === 'primary'
        ? 'gradator2-presets-raw-primary.json'
        : 'gradator2-presets-raw-backup.json';
    triggerTextFileDownload(filename, raw, 'text/plain;charset=utf-8');
    return true;
  }

  function createImportPlanForParsedPresets(
    importedPresets: readonly UserPreset[],
    importedWarnings: Readonly<Record<string, readonly GradientValidationWarning[]>>,
  ): {
    readonly plan: PresetImportPlan;
    readonly snapshot: StorageRawSnapshot;
  } {
    const fresh = refreshFromStorage({ isExternal: false });
    const snapshot = getRawSnapshotFromReadResult(fresh);
    const plan = planPresetImport(importedPresets, userPresets.value, importedWarnings);
    return { plan, snapshot };
  }

  async function commitJsonImport(commitOptions: {
    readonly plan: PresetImportPlan;
    readonly decisions: Readonly<Record<string, ImportConflictResolution | undefined>>;
    readonly expectedSnapshot: StorageRawSnapshot;
  }): Promise<PresetImportCommitResult> {
    const now = getNowIso();
    let importSummary: {
      readonly added: number;
      readonly overwritten: number;
      readonly skippedIdentical: number;
      readonly skippedConflict: number;
    } | null = null;
    let planErrorCode:
      | 'UNRESOLVED_CONFLICTS'
      | 'CONFLICT_STATE_CHANGED'
      | 'VALIDATION_ERROR'
      | null = null;

    const writeRes = await commitPresetMutation({
      expectedSnapshot: commitOptions.expectedSnapshot,
      nowIso: now,
      deps: options.repositoryDeps,
      mutate: (latestPresets) => {
        const applied = applyPresetImportPlan(
          commitOptions.plan,
          commitOptions.decisions,
          latestPresets,
        );
        if (!applied.ok) {
          planErrorCode =
            applied.code === 'PRESET_COUNT_EXCEEDED' ? 'VALIDATION_ERROR' : applied.code;
          return {
            ok: false,
            code: applied.code === 'PRESET_COUNT_EXCEEDED' ? 'VALIDATION_ERROR' : 'PRESET_CONFLICT',
            message: applied.message,
          };
        }
        importSummary = applied.summary;
        return {
          ok: true,
          nextPresets: applied.nextPresets,
        };
      },
    });

    if (!writeRes.ok) {
      if (planErrorCode === 'UNRESOLVED_CONFLICTS') {
        return { ok: false, code: 'UNRESOLVED_CONFLICTS', message: writeRes.message };
      }
      if (planErrorCode === 'CONFLICT_STATE_CHANGED' || writeRes.code === 'STORAGE_CONFLICT') {
        if (writeRes.latestState !== undefined) {
          applyStorageReadState(writeRes.latestState, false);
        }
        return {
          ok: false,
          code: 'STORAGE_CONFLICT',
          message:
            '確定直前に他のタブ等でプリセットが変更されたため、競合状態を再確認してください。',
        };
      }
      return handleWriteFailure(writeRes);
    }

    applyWriteSuccess(writeRes);
    // Q8: Do NOT replace current editing gradient; simply reconcile external modification notice
    reconcileActivePresetLinkWithList();

    const summary = importSummary!;
    if (summary.added > 0 || summary.overwritten > 0) {
      catalogTab.value = 'user';
    }
    statusToast.value = `JSON インポート完了（追加 ${summary.added} / 上書き ${summary.overwritten} / スキップ ${summary.skippedIdentical + summary.skippedConflict}）。`;
    return { ok: true, summary };
  }

  async function confirmRestoreFromBackup(
    expectedSnapshot: StorageRawSnapshot,
  ): Promise<PresetSimpleResult> {
    const writeRes = await restoreFromBackup({
      expectedSnapshot,
      nowIso: getNowIso(),
      deps: options.repositoryDeps,
    });
    if (!writeRes.ok) {
      return handleWriteFailure(writeRes);
    }
    applyWriteSuccess(writeRes);
    reconcileActivePresetLinkWithList();
    statusToast.value = 'バックアップからプリセットを復元しました。';
    return { ok: true };
  }

  async function confirmResetCorruptedStorage(
    expectedSnapshot: StorageRawSnapshot,
  ): Promise<PresetSimpleResult> {
    const writeRes = await resetCorruptedStorage({
      expectedSnapshot,
      nowIso: getNowIso(),
      deps: options.repositoryDeps,
    });
    if (!writeRes.ok) {
      return handleWriteFailure(writeRes);
    }
    applyWriteSuccess(writeRes);
    reconcileActivePresetLinkWithList();
    statusToast.value = '保存データを初期化しました。';
    return { ok: true };
  }

  const unsubscribe = subscribePresetStorageChanges(() => {
    refreshFromStorage({ isExternal: true });
  });

  if (getCurrentScope()) {
    onScopeDispose(() => {
      unsubscribe();
    });
  }

  return {
    builtinPresets: BUILTIN_PRESETS,
    userPresets: computed(() => userPresets.value),
    warningsByPresetId: computed(() => warningsByPresetId.value),
    storageState: computed(() => storageState.value),
    storageSnapshot,
    storageStatus,
    canPersist,
    catalogTab,
    searchQuery,
    kindFilter,
    favoritesOnly,
    sortOrder,
    filteredBuiltinPresets,
    filteredUserPresets,
    activePresetLink: computed(() => activePresetLink.value),
    activeSourceNotice: readonly(activeSourceNotice),
    isActiveSourceDeleted,
    activeExternalModification,
    hasUnsavedChanges,
    canOverwriteActive,
    pendingLoadRequest: computed(() => pendingLoadRequest.value),
    overwriteConflict: computed(() => overwriteConflict.value),
    lastWriteError: computed(() => lastWriteError.value),
    externalSyncMessage: readonly(externalSyncMessage),
    statusToast: readonly(statusToast),
    refreshFromStorage,
    clearLastWriteError,
    dismissExternalSyncMessage,
    dismissOverwriteConflict,
    clearStatusToast,
    requestLoad,
    cancelPendingLoad,
    confirmLoadDiscard,
    confirmLoadSaveAndProceed,
    saveAsNewPreset,
    saveGradientAsNewPreset,
    overwriteActivePreset,
    duplicatePreset,
    renamePreset,
    toggleFavoritePreset,
    deletePreset,
    exportUserPresets,
    exportCurrentDraftAsJson,
    downloadRawStorageSnapshot,
    createImportPlanForParsedPresets,
    commitJsonImport,
    confirmRestoreFromBackup,
    confirmResetCorruptedStorage,
    dispose: unsubscribe,
  };
}
