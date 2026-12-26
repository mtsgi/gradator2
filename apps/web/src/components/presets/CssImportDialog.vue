<script setup lang="ts">
import type { Gradient } from '@gradator/core';
import { Check, CircleAlert, Info, TriangleAlert } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import {
  analyzeCssGradientInput,
  type CssImportAnalysisResult,
  type CssImportMode,
} from '../../lib/css-import.ts';
import { MAX_PRESET_NAME_LENGTH, validatePresetNameInput } from '../../lib/preset-schema.ts';
import UiDialog from '../ui/UiDialog.vue';
import PresetThumbnail from './PresetThumbnail.vue';

interface CssImportDialogProps {
  open: boolean;
  canPersist: boolean;
  saveAsPreset: (
    name: string,
    gradient: Gradient,
  ) => Promise<{
    readonly ok: boolean;
    readonly message?: string;
  }>;
}

const props = defineProps<CssImportDialogProps>();

const emit = defineEmits<{
  'update:open': [open: boolean];
  'open-in-editor': [gradient: Gradient, label: string];
}>();

const cssInput = ref('');
const parseMode = ref<CssImportMode>('auto');
const presetNameInput = ref('');
const hasEditedPresetName = ref(false);
const actionError = ref<string | null>(null);
const actionSuccess = ref<string | null>(null);
const isSaving = ref(false);

const CSS_SAMPLES = [
  {
    label: 'Linear 関数',
    css: 'linear-gradient(135deg, #38bdf8 0%, #8b5cf6 100%)',
  },
  {
    label: 'CSS 宣言',
    css: 'background-image: radial-gradient(circle at 30% 30%, hsl(195 95% 65%) 0%, rgb(17 24 39 / 0.95) 100%);',
  },
  {
    label: 'Repeating Conic',
    css: 'repeating-conic-gradient(from 0deg at 50% 50%, #fbbf24 0deg 15deg, #1e293b 15deg 30deg)',
  },
] as const;

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      cssInput.value = '';
      parseMode.value = 'auto';
      presetNameInput.value = '';
      hasEditedPresetName.value = false;
      actionError.value = null;
      actionSuccess.value = null;
      isSaving.value = false;
    }
  },
);

/**
 * Computed directly from `cssInput` + `parseMode` so any edit immediately
 * invalidates prior results and makes applying stale parse output impossible.
 */
const analysis = computed<CssImportAnalysisResult>(() =>
  analyzeCssGradientInput(cssInput.value, parseMode.value),
);

watch(analysis, (next) => {
  actionError.value = null;
  actionSuccess.value = null;
  if (next.status === 'ok' && !hasEditedPresetName.value) {
    presetNameInput.value = next.suggestedName;
  }
});

const canApplyAnalysis = computed(
  () => analysis.value.status === 'ok' && analysis.value.source === cssInput.value,
);

function handleInputUpdate(event: Event): void {
  cssInput.value = (event.target as HTMLTextAreaElement).value;
}

function handlePresetNameInput(event: Event): void {
  presetNameInput.value = (event.target as HTMLInputElement).value;
  hasEditedPresetName.value = true;
  actionError.value = null;
}

function applySample(css: string): void {
  cssInput.value = css;
  hasEditedPresetName.value = false;
}

async function handleSaveToPresets(): Promise<void> {
  const current = analysis.value;
  if (current.status !== 'ok' || current.source !== cssInput.value || !props.canPersist) {
    return;
  }
  const checked = validatePresetNameInput(presetNameInput.value || current.suggestedName);
  if (!checked.ok) {
    actionError.value = checked.message;
    return;
  }

  isSaving.value = true;
  actionError.value = null;
  actionSuccess.value = null;
  try {
    const res = await props.saveAsPreset(checked.name, current.gradient);
    if (!res.ok) {
      actionError.value = res.message ?? 'プリセットの保存に失敗しました。';
      return;
    }
    actionSuccess.value = `「${checked.name}」をプリセットに保存しました（現在のエディタ内容は変更していません）。`;
  } finally {
    isSaving.value = false;
  }
}

function handleOpenInEditor(): void {
  const current = analysis.value;
  if (current.status !== 'ok' || current.source !== cssInput.value) {
    return;
  }
  const label = presetNameInput.value.trim() || current.suggestedName;
  emit('open-in-editor', current.gradient, label);
}
</script>

<template>
  <UiDialog
    :open="open"
    title="CSS からインポート"
    description="単一の CSS Gradient 関数または単一 CSS 宣言を解析します。解析だけでは既存のプリセットや編集内容は変更されません。"
    @update:open="emit('update:open', $event)"
  >
    <div class="css-import" data-testid="css-import-dialog">
      <div class="css-import__top-row">
        <div class="css-import__modes" role="group" aria-label="CSS 解析モード">
          <button
            type="button"
            class="css-import__mode-btn"
            :aria-pressed="parseMode === 'auto'"
            data-testid="css-import-mode-auto"
            @click="parseMode = 'auto'"
          >
            自動判定
          </button>
          <button
            type="button"
            class="css-import__mode-btn"
            :aria-pressed="parseMode === 'function'"
            data-testid="css-import-mode-function"
            @click="parseMode = 'function'"
          >
            関数のみ
          </button>
          <button
            type="button"
            class="css-import__mode-btn"
            :aria-pressed="parseMode === 'declaration'"
            data-testid="css-import-mode-declaration"
            @click="parseMode = 'declaration'"
          >
            CSS 宣言
          </button>
        </div>

        <div class="css-import__samples" aria-label="サンプル入力">
          <button
            v-for="sample in CSS_SAMPLES"
            :key="sample.label"
            type="button"
            class="css-import__sample-btn"
            @click="applySample(sample.css)"
          >
            {{ sample.label }}
          </button>
        </div>
      </div>

      <label class="css-import__field">
        <span class="css-import__label">CSS グラデーション文字列</span>
        <textarea
          :value="cssInput"
          rows="4"
          class="css-import__textarea"
          placeholder="例: background-image: linear-gradient(135deg, #38bdf8 0%, #8b5cf6 100%);"
          spellcheck="false"
          data-testid="css-import-textarea"
          @input="handleInputUpdate"
        />
      </label>

      <!-- Parse Error State -->
      <div
        v-if="analysis.status === 'error'"
        class="css-import__errors"
        role="alert"
        data-testid="css-import-errors"
      >
        <p class="css-import__status-title">
          <CircleAlert :size="15" class="ui-icon" aria-hidden="true" />
          <span>解析エラー（{{ analysis.errors.length }} 件）</span>
        </p>
        <ul class="css-import__issue-list">
          <li v-for="(err, idx) in analysis.errors" :key="`${err.code}-${idx}`">
            <div>
              <code>{{ err.code }}</code>
              <span v-if="err.location" class="css-import__loc">
                ({{ err.location.line }}行 {{ err.location.column }}列)
              </span>
              : {{ err.message }}
            </div>
            <pre
              v-if="err.location && err.location.lineText.length > 0"
              class="css-import__snippet"
            ><code>{{ err.location.lineText.slice(0, err.location.highlightStart) }}<mark>{{ err.location.lineText.slice(err.location.highlightStart, err.location.highlightEnd) }}</mark>{{ err.location.lineText.slice(err.location.highlightEnd) }}</code></pre>
          </li>
        </ul>
      </div>

      <!-- Parse Success Preview & Metadata -->
      <div
        v-else-if="analysis.status === 'ok'"
        class="css-import__preview-card"
        data-testid="css-import-preview"
      >
        <PresetThumbnail :gradient="analysis.gradient" size="lg" />

        <div class="css-import__meta-row" data-testid="css-import-meta">
          <span class="css-import__chip">{{ analysis.metadata.functionName }}</span>
          <span class="css-import__chip">Color Stop: {{ analysis.metadata.colorStopCount }}</span>
          <span v-if="analysis.metadata.colorHintCount > 0" class="css-import__chip">
            Color Hint: {{ analysis.metadata.colorHintCount }}
          </span>
          <span
            v-if="analysis.metadata.property !== null"
            class="css-import__chip css-import__chip--decl"
            data-testid="css-import-meta-property"
          >
            property: {{ analysis.metadata.property }}
          </span>
          <span
            v-if="analysis.metadata.important"
            class="css-import__chip css-import__chip--warn"
            data-testid="css-import-meta-important"
          >
            !important
          </span>
        </div>

        <p
          v-if="analysis.metadata.hasDiscardedDeclarationMeta"
          class="css-import__meta-note"
          data-testid="css-import-meta-discard-note"
        >
          <Info :size="14" class="ui-icon" aria-hidden="true" />
          <span>
            宣言の <code>property</code>（{{ analysis.metadata.property }}）や
            <code>!important</code> は解析結果の確認用として表示されます。Gradient
            モデル・プリセット保存・エディタ CSS 出力（既定
            <code>background-image</code>）には保持されません。
          </span>
        </p>

        <div
          v-if="analysis.warnings.length > 0"
          class="css-import__warnings"
          role="status"
          data-testid="css-import-warnings"
        >
          <p class="css-import__status-title">
            <TriangleAlert :size="15" class="ui-icon" aria-hidden="true" />
            <span>警告（{{ analysis.warnings.length }} 件・保持して適用可能）</span>
          </p>
          <ul class="css-import__issue-list">
            <li v-for="(warn, idx) in analysis.warnings" :key="`${warn.code}-${idx}`">
              <code>{{ warn.code }}</code>
              <span v-if="warn.location" class="css-import__loc">
                ({{ warn.location.line }}行 {{ warn.location.column }}列)
              </span>
              : {{ warn.message }}
            </li>
          </ul>
        </div>

        <label class="css-import__field">
          <span class="css-import__label">プリセット保存時の名前</span>
          <input
            :value="presetNameInput"
            type="text"
            class="css-import__name-input"
            :maxlength="MAX_PRESET_NAME_LENGTH"
            placeholder="プリセット名を入力"
            data-testid="css-import-preset-name"
            @input="handlePresetNameInput"
          />
        </label>
      </div>

      <p
        v-if="actionSuccess"
        class="css-import__success"
        role="status"
        data-testid="css-import-success"
      >
        <Check :size="15" class="ui-icon" aria-hidden="true" />
        <span>{{ actionSuccess }}</span>
      </p>

      <p
        v-if="actionError"
        class="css-import__errors"
        role="alert"
        data-testid="css-import-action-error"
      >
        {{ actionError }}
      </p>
    </div>

    <template #footer>
      <div class="css-import__footer">
        <button
          type="button"
          class="ui-button"
          data-testid="css-import-close"
          @click="emit('update:open', false)"
        >
          閉じる
        </button>
        <button
          type="button"
          class="ui-button ui-button--accent"
          :disabled="!canApplyAnalysis || !canPersist || isSaving"
          data-testid="css-import-save-preset"
          @click="handleSaveToPresets"
        >
          プリセットに保存
        </button>
        <button
          type="button"
          class="ui-button ui-button--primary"
          :disabled="!canApplyAnalysis"
          data-testid="css-import-open-editor"
          @click="handleOpenInEditor"
        >
          エディタで開く
        </button>
      </div>
    </template>
  </UiDialog>
</template>

<style scoped>
.css-import {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.css-import__top-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs);
}

.css-import__modes {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
}

.css-import__mode-btn {
  min-height: 1.75rem;
  padding: 0 var(--space-sm);
  border: 0;
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
}

.css-import__mode-btn[aria-pressed='true'] {
  background-color: var(--color-control);
  color: var(--color-text);
}

.css-import__samples {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2xs);
}

.css-import__sample-btn {
  min-height: 1.625rem;
  padding: 0 var(--space-xs);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-xs);
  background-color: var(--color-surface-subtle);
  color: var(--color-text-muted);
  font-size: 0.7rem;
  cursor: pointer;
}

.css-import__sample-btn:hover {
  color: var(--color-text);
  background-color: var(--color-surface-hover);
}

.css-import__field {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
}

.css-import__label {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text-muted);
}

.css-import__textarea {
  width: 100%;
  padding: var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-canvas);
  color: var(--color-text);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  line-height: 1.5;
  resize: vertical;
}

.css-import__name-input {
  width: 100%;
  min-height: var(--size-control-md);
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-bg);
  color: var(--color-text);
  font-size: var(--text-sm);
}

.css-import__preview-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  padding: var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-subtle);
}

.css-import__meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2xs);
}

.css-import__chip {
  padding: 2px 7px;
  border-radius: var(--radius-xs);
  background-color: var(--color-surface-elevated);
  border: 1px solid var(--color-border);
  font-family: var(--font-mono);
  font-size: 0.7rem;
  color: var(--color-text-subtle);
}

.css-import__chip--decl {
  background-color: var(--color-accent-subtle);
  border-color: rgb(129 140 248 / 0.35);
  color: var(--color-accent-hover);
}

.css-import__chip--warn {
  background-color: var(--color-warning-subtle);
  border-color: rgb(251 191 36 / 0.35);
  color: var(--color-warning);
}

.css-import__meta-note {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
  border: 1px solid var(--color-border);
  color: var(--color-text-muted);
  font-size: 0.72rem;
  line-height: 1.45;
}

.css-import__errors {
  margin: 0;
  padding: var(--space-sm);
  border-radius: var(--radius-sm);
  background-color: var(--color-danger-subtle);
  border: 1px solid rgb(248 113 113 / 0.35);
  color: var(--color-danger);
  font-size: var(--text-xs);
}

.css-import__warnings {
  padding: var(--space-sm);
  border-radius: var(--radius-sm);
  background-color: var(--color-warning-subtle);
  border: 1px solid rgb(251 191 36 / 0.35);
  color: var(--color-warning);
  font-size: var(--text-xs);
}

.css-import__success {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  background-color: var(--color-success-subtle);
  color: var(--color-success);
  font-size: var(--text-xs);
}

.css-import__status-title {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  margin: 0 0 var(--space-2xs);
  font-weight: 700;
}

.css-import__issue-list {
  margin: 0;
  padding-left: var(--space-lg);
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  color: var(--color-text);
  overflow-wrap: anywhere;
}

.css-import__loc {
  font-family: var(--font-mono);
  color: var(--color-text-muted);
}

.css-import__snippet {
  margin: var(--space-2xs) 0 0;
  padding: var(--space-2xs) var(--space-xs);
  border-radius: var(--radius-xs);
  background-color: var(--color-canvas);
  overflow-x: auto;
  font-family: var(--font-mono);
  font-size: 0.7rem;
}

.css-import__snippet mark {
  background-color: rgb(248 113 113 / 0.35);
  color: var(--color-text);
  border-radius: 2px;
  padding: 0 2px;
}

.css-import__footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-xs);
  width: 100%;
}

@media (pointer: coarse) {
  .css-import__mode-btn {
    min-height: var(--size-touch-target);
  }
}
</style>
