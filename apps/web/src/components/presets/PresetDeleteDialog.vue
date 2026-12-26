<script setup lang="ts">
import type { UserPreset } from '../../lib/preset-schema.ts';
import UiDialog from '../ui/UiDialog.vue';
import PresetThumbnail from './PresetThumbnail.vue';

interface PresetDeleteDialogProps {
  open: boolean;
  preset: UserPreset | null;
  isActivePreset: boolean;
  staleReconfirm?: boolean;
  errorMessage?: string | null;
}

withDefaults(defineProps<PresetDeleteDialogProps>(), {
  staleReconfirm: false,
  errorMessage: null,
});

const emit = defineEmits<{
  'update:open': [open: boolean];
  confirm: [];
}>();
</script>

<template>
  <UiDialog
    :open="open"
    title="プリセットを削除"
    description="この操作は取り消せません。削除するプリセットを確認してください。"
    @update:open="emit('update:open', $event)"
  >
    <div v-if="preset" class="delete-dialog" data-testid="preset-delete-dialog">
      <p
        v-if="staleReconfirm"
        class="delete-dialog__stale"
        role="status"
        data-testid="preset-delete-stale-notice"
      >
        削除確認の表示後に他タブ等でプリセット内容が更新されたため、削除を中止しました。以下の最新内容を確認したうえで、あらためて削除を実行するか判断してください。
      </p>

      <PresetThumbnail :gradient="preset.gradient" size="md" />
      <p class="delete-dialog__name" data-testid="preset-delete-target-name">
        {{ preset.name }}
      </p>
      <p v-if="staleReconfirm" class="delete-dialog__meta" data-testid="preset-delete-target-meta">
        更新日時: {{ preset.updatedAt }} / お気に入り: {{ preset.favorite ? 'ON' : 'OFF' }}
      </p>
      <p v-if="isActivePreset" class="delete-dialog__note" data-testid="preset-delete-active-note">
        現在エディタで編集中のプリセットですが、削除後もキャンバスの内容はそのまま維持されます（削除済み
        ID への再上書きは防止されます）。
      </p>
      <p
        v-if="errorMessage"
        class="delete-dialog__error"
        role="alert"
        data-testid="preset-delete-error"
      >
        {{ errorMessage }}
      </p>
    </div>

    <template #footer>
      <button
        type="button"
        class="ui-button"
        data-testid="preset-delete-cancel"
        @click="emit('update:open', false)"
      >
        キャンセル
      </button>
      <button
        type="button"
        class="ui-button ui-button--danger delete-dialog__confirm-btn"
        data-testid="preset-delete-confirm"
        @click="emit('confirm')"
      >
        {{ staleReconfirm ? '最新内容を確認して削除する' : '削除する' }}
      </button>
    </template>
  </UiDialog>
</template>

<style scoped>
.delete-dialog {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.delete-dialog__stale {
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  border: 1px solid rgb(251 191 36 / 0.4);
  background-color: var(--color-warning-subtle);
  color: var(--color-warning);
  font-size: var(--text-xs);
  line-height: 1.45;
}

.delete-dialog__name {
  margin: 0;
  font-size: var(--text-base);
  font-weight: 700;
  color: var(--color-text);
  overflow-wrap: anywhere;
}

.delete-dialog__meta {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 0.72rem;
  color: var(--color-text-muted);
}

.delete-dialog__note {
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  background-color: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  font-size: var(--text-xs);
  color: var(--color-text-subtle);
  line-height: 1.5;
}

.delete-dialog__error {
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  background-color: var(--color-danger-subtle);
  color: var(--color-danger);
  font-size: var(--text-xs);
}

.delete-dialog__confirm-btn {
  background-color: var(--color-danger-subtle);
  border-color: var(--color-danger);
  color: var(--color-danger);
  font-weight: 600;
}
</style>
