<script setup lang="ts">
import type { Gradient } from '@gradator/core';
import { ref, watch } from 'vue';
import { MAX_PRESET_NAME_LENGTH, validatePresetNameInput } from '../../lib/preset-schema.ts';
import UiDialog from '../ui/UiDialog.vue';
import PresetThumbnail from './PresetThumbnail.vue';

export type PresetNameDialogMode = 'save-new' | 'save-as' | 'rename' | 'save-before-load';

interface PresetNameDialogProps {
  open: boolean;
  mode: PresetNameDialogMode;
  initialName: string;
  previewGradient: Gradient | null;
  errorMessage?: string | null;
  submitting?: boolean;
}

const props = withDefaults(defineProps<PresetNameDialogProps>(), {
  errorMessage: null,
  submitting: false,
});

const emit = defineEmits<{
  'update:open': [open: boolean];
  submit: [name: string];
}>();

const nameInput = ref(props.initialName);
const localError = ref<string | null>(null);

watch(
  () => [props.open, props.initialName] as const,
  ([isOpen, nextInitial]) => {
    if (isOpen) {
      nameInput.value = nextInitial;
      localError.value = null;
    }
  },
);

const dialogTitle = () => {
  switch (props.mode) {
    case 'save-new':
      return '新規プリセットとして保存';
    case 'save-as':
      return '別名でプリセットを保存';
    case 'rename':
      return 'プリセット名を変更';
    case 'save-before-load':
      return '現在の編集内容を保存してから読み込む';
  }
};

const submitLabel = () => {
  switch (props.mode) {
    case 'rename':
      return '名前を変更';
    case 'save-before-load':
      return '保存して読み込む';
    default:
      return '保存する';
  }
};

function handleFormSubmit(): void {
  const checked = validatePresetNameInput(nameInput.value);
  if (!checked.ok) {
    localError.value = checked.message;
    return;
  }
  localError.value = null;
  emit('submit', checked.name);
}
</script>

<template>
  <UiDialog :open="open" :title="dialogTitle()" @update:open="emit('update:open', $event)">
    <form
      class="preset-name-form"
      data-testid="preset-name-dialog"
      @submit.prevent="handleFormSubmit"
    >
      <PresetThumbnail v-if="previewGradient" :gradient="previewGradient" size="md" />

      <label class="preset-name-form__field">
        <span class="preset-name-form__label">プリセット名</span>
        <input
          v-model="nameInput"
          type="text"
          class="preset-name-form__input"
          :maxlength="MAX_PRESET_NAME_LENGTH"
          placeholder="例: Sunset Linear"
          autocomplete="off"
          data-testid="preset-name-input"
        />
        <span class="preset-name-form__hint">
          {{ nameInput.trim().length }} / {{ MAX_PRESET_NAME_LENGTH }} 文字（HTML
          タグは文字列としてそのまま表示されます）
        </span>
      </label>

      <p
        v-if="localError || errorMessage"
        class="preset-name-form__error"
        role="alert"
        data-testid="preset-name-error"
      >
        {{ localError ?? errorMessage }}
      </p>

      <div class="preset-name-form__actions">
        <button
          type="button"
          class="ui-button"
          data-testid="preset-name-cancel"
          @click="emit('update:open', false)"
        >
          キャンセル
        </button>
        <button
          type="submit"
          class="ui-button ui-button--primary"
          :disabled="submitting"
          data-testid="preset-name-submit"
        >
          {{ submitLabel() }}
        </button>
      </div>
    </form>
  </UiDialog>
</template>

<style scoped>
.preset-name-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.preset-name-form__field {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
}

.preset-name-form__label {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text-subtle);
}

.preset-name-form__input {
  width: 100%;
  min-height: var(--size-control-md);
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-bg);
  color: var(--color-text);
  font-size: var(--text-sm);
}

.preset-name-form__input:focus {
  border-color: var(--color-border-focus);
}

.preset-name-form__hint {
  font-size: 0.7rem;
  color: var(--color-text-muted);
}

.preset-name-form__error {
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  background-color: var(--color-danger-subtle);
  color: var(--color-danger);
  font-size: var(--text-xs);
}

.preset-name-form__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-sm);
  margin-top: var(--space-xs);
}
</style>
