<script setup lang="ts">
import type { PresetStorageReadResult } from '../../lib/preset-repository.ts';
import UiDialog from '../ui/UiDialog.vue';

export type StorageRecoveryMode = 'restore-backup' | 'reset-storage';

interface StorageRecoveryDialogProps {
  open: boolean;
  mode: StorageRecoveryMode;
  storageState: PresetStorageReadResult;
  staleConflictMessage: string | null;
  errorMessage: string | null;
}

defineProps<StorageRecoveryDialogProps>();

const emit = defineEmits<{
  'update:open': [open: boolean];
  confirm: [];
  'download-raw': [target: 'primary' | 'backup'];
}>();
</script>

<template>
  <UiDialog
    :open="open"
    :title="mode === 'restore-backup' ? 'バックアップから復元' : '保存データを空で初期化'"
    @update:open="emit('update:open', $event)"
  >
    <div class="recovery-dialog" data-testid="storage-recovery-dialog">
      <p
        v-if="staleConflictMessage"
        class="recovery-dialog__stale"
        role="status"
        data-testid="storage-recovery-stale"
      >
        {{ staleConflictMessage }}
      </p>

      <template v-if="mode === 'restore-backup'">
        <p class="recovery-dialog__body">
          正常な 1
          世代バックアップからユーザープリセットを復元し、主データ（<code>gradator2.presets</code>）を回復します。現在エディタで編集中のキャンバス内容は維持されます。
        </p>
        <p
          v-if="
            (storageState.status === 'corrupted' ||
              storageState.status === 'primary-missing-with-backup') &&
            storageState.recoverableBackup !== null
          "
          class="recovery-dialog__meta"
          data-testid="storage-recovery-backup-meta"
        >
          復元対象: {{ storageState.recoverableBackup.presets.length }} 件（更新日時:
          {{ storageState.recoverableBackup.updatedAt }}）
        </p>
      </template>

      <template v-else>
        <p class="recovery-dialog__body">
          破損または未復旧の保存データを破棄し、空の v1
          プリセットデータで初期化します。必要であれば初期化前に原文をダウンロードして退避してください。
        </p>
      </template>

      <div class="recovery-dialog__downloads">
        <button
          v-if="storageState.rawPrimary !== null"
          type="button"
          class="ui-button ui-button--compact"
          data-testid="recovery-dialog-download-primary"
          @click="emit('download-raw', 'primary')"
        >
          主データ原文をダウンロード
        </button>
        <button
          v-if="storageState.rawBackup !== null"
          type="button"
          class="ui-button ui-button--compact"
          data-testid="recovery-dialog-download-backup"
          @click="emit('download-raw', 'backup')"
        >
          バックアップ原文をダウンロード
        </button>
      </div>

      <p
        v-if="errorMessage"
        class="recovery-dialog__error"
        role="alert"
        data-testid="storage-recovery-error"
      >
        {{ errorMessage }}
      </p>
    </div>

    <template #footer>
      <button
        type="button"
        class="ui-button"
        data-testid="storage-recovery-cancel"
        @click="emit('update:open', false)"
      >
        キャンセル
      </button>
      <button
        type="button"
        class="ui-button"
        :class="mode === 'restore-backup' ? 'ui-button--primary' : 'ui-button--danger'"
        :disabled="
          storageState.status === 'future-version' ||
          (mode === 'restore-backup' &&
            storageState.status !== 'primary-missing-with-backup' &&
            !(storageState.status === 'corrupted' && storageState.recoverableBackup !== null))
        "
        data-testid="storage-recovery-confirm"
        @click="emit('confirm')"
      >
        {{ mode === 'restore-backup' ? 'バックアップから復元する' : '空の状態で初期化する' }}
      </button>
    </template>
  </UiDialog>
</template>

<style scoped>
.recovery-dialog {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.recovery-dialog__stale {
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  border: 1px solid rgb(251 191 36 / 0.4);
  background-color: var(--color-warning-subtle);
  color: var(--color-warning);
  font-size: var(--text-xs);
}

.recovery-dialog__body {
  margin: 0;
  font-size: var(--text-sm);
  line-height: 1.5;
  color: var(--color-text);
}

.recovery-dialog__meta {
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  background-color: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--color-text-subtle);
}

.recovery-dialog__downloads {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
}

.recovery-dialog__error {
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  background-color: var(--color-danger-subtle);
  color: var(--color-danger);
  font-size: var(--text-xs);
}
</style>
