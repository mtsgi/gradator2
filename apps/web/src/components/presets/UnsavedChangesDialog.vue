<script setup lang="ts">
import type { PresetLoadTarget } from '../../composables/usePresetState.ts';
import UiDialog from '../ui/UiDialog.vue';
import PresetThumbnail from './PresetThumbnail.vue';

interface UnsavedChangesDialogProps {
  open: boolean;
  target: PresetLoadTarget | null;
  canOverwriteDirectly: boolean;
  activePresetName: string | null;
  errorMessage?: string | null;
}

withDefaults(defineProps<UnsavedChangesDialogProps>(), {
  errorMessage: null,
});

const emit = defineEmits<{
  'update:open': [open: boolean];
  'save-and-load': [];
  'discard-and-load': [];
  cancel: [];
}>();

function targetTitle(target: PresetLoadTarget | null): string {
  if (!target) {
    return '';
  }
  if (target.source === 'builtin' || target.source === 'user') {
    return target.preset.name;
  }
  return target.label ?? 'CSS インポート結果';
}
</script>

<template>
  <UiDialog
    :open="open"
    title="未保存の変更があります"
    description="このまま読み込むと、現在編集中の変更が失われます。操作を選択してください。"
    @update:open="emit('update:open', $event)"
  >
    <div v-if="target" class="unsaved-dialog" data-testid="unsaved-changes-dialog">
      <div class="unsaved-dialog__target">
        <span class="unsaved-dialog__target-label">読み込み対象</span>
        <strong class="unsaved-dialog__target-name" data-testid="unsaved-target-name">
          {{ targetTitle(target) }}
        </strong>
        <PresetThumbnail
          :gradient="target.source === 'css-import' ? target.gradient : target.preset.gradient"
          size="md"
        />
      </div>

      <p class="unsaved-dialog__hint">
        {{
          canOverwriteDirectly && activePresetName
            ? `「保存して読み込む」を選ぶと「${activePresetName}」を上書き保存してから読み込みます。`
            : '「保存して読み込む」を選ぶと、新しいユーザープリセットとして名前を付けて保存してから読み込みます。'
        }}
      </p>

      <p
        v-if="errorMessage"
        class="unsaved-dialog__error"
        role="alert"
        data-testid="unsaved-save-error"
      >
        {{ errorMessage }}
      </p>
    </div>

    <template #footer>
      <div class="unsaved-dialog__actions">
        <button
          type="button"
          class="ui-button"
          data-testid="unsaved-cancel"
          @click="emit('cancel')"
        >
          キャンセル
        </button>
        <button
          type="button"
          class="ui-button ui-button--danger"
          data-testid="unsaved-discard-and-load"
          @click="emit('discard-and-load')"
        >
          変更を破棄して読み込む
        </button>
        <button
          type="button"
          class="ui-button ui-button--primary"
          data-testid="unsaved-save-and-load"
          @click="emit('save-and-load')"
        >
          保存して読み込む
        </button>
      </div>
    </template>
  </UiDialog>
</template>

<style scoped>
.unsaved-dialog {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.unsaved-dialog__target {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-subtle);
}

.unsaved-dialog__target-label {
  font-size: 0.7rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-muted);
}

.unsaved-dialog__target-name {
  font-size: var(--text-sm);
  color: var(--color-text);
  overflow-wrap: anywhere;
}

.unsaved-dialog__hint {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-text-muted);
  line-height: 1.5;
}

.unsaved-dialog__error {
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  background-color: var(--color-danger-subtle);
  color: var(--color-danger);
  font-size: var(--text-xs);
}

.unsaved-dialog__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-xs);
  width: 100%;
}
</style>
