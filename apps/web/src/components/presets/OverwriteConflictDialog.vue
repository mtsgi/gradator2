<script setup lang="ts">
import type { OverwriteConflictState } from '../../composables/usePresetState.ts';
import UiDialog from '../ui/UiDialog.vue';
import PresetThumbnail from './PresetThumbnail.vue';

interface OverwriteConflictDialogProps {
  conflict: OverwriteConflictState | null;
  errorMessage?: string | null;
}

withDefaults(defineProps<OverwriteConflictDialogProps>(), {
  errorMessage: null,
});

const emit = defineEmits<{
  'update:open': [open: boolean];
  'confirm-overwrite': [];
  'save-as-new': [];
  cancel: [];
}>();
</script>

<template>
  <UiDialog
    :open="conflict !== null"
    title="保存元プリセットの外部変更を検出"
    description="読み込み後に保存元のプリセットが外部（別タブ・JSON インポート等）で更新されています。最新の保存内容を確認してください。"
    @update:open="emit('update:open', $event)"
  >
    <div v-if="conflict" class="conflict-dialog" data-testid="overwrite-conflict-dialog">
      <p
        v-if="conflict.isStaleReconfirm"
        class="conflict-dialog__stale"
        role="status"
        data-testid="overwrite-conflict-stale"
      >
        確認表示後に保存元がさらに更新されました。以下の最新内容を確認したうえで再選択してください。
      </p>

      <div class="conflict-dialog__card">
        <span class="conflict-dialog__label">現在保存されている最新内容</span>
        <PresetThumbnail :gradient="conflict.externalPreset.gradient" size="md" />
        <div class="conflict-dialog__meta">
          <strong data-testid="overwrite-conflict-external-name">
            {{ conflict.externalPreset.name }}
          </strong>
          <span>更新日時: {{ conflict.externalPreset.updatedAt }}</span>
          <span>お気に入り: {{ conflict.externalPreset.favorite ? 'ON' : 'OFF' }}</span>
        </div>
      </div>

      <p v-if="errorMessage" class="conflict-dialog__error" role="alert">
        {{ errorMessage }}
      </p>
    </div>

    <template #footer>
      <div class="conflict-dialog__actions">
        <button
          type="button"
          class="ui-button"
          data-testid="overwrite-conflict-cancel"
          @click="emit('cancel')"
        >
          キャンセル
        </button>
        <button
          type="button"
          class="ui-button ui-button--accent"
          data-testid="overwrite-conflict-save-as"
          @click="emit('save-as-new')"
        >
          別名で保存
        </button>
        <button
          type="button"
          class="ui-button ui-button--primary"
          data-testid="overwrite-conflict-confirm"
          @click="emit('confirm-overwrite')"
        >
          最新内容を上書き保存
        </button>
      </div>
    </template>
  </UiDialog>
</template>

<style scoped>
.conflict-dialog {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.conflict-dialog__stale {
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  border: 1px solid rgb(251 191 36 / 0.4);
  background-color: var(--color-warning-subtle);
  color: var(--color-warning);
  font-size: var(--text-xs);
}

.conflict-dialog__card {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-subtle);
}

.conflict-dialog__label {
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--color-text-muted);
}

.conflict-dialog__meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: var(--text-xs);
  color: var(--color-text-subtle);
}

.conflict-dialog__error {
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  background-color: var(--color-danger-subtle);
  color: var(--color-danger);
  font-size: var(--text-xs);
}

.conflict-dialog__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-xs);
  width: 100%;
}
</style>
