<script setup lang="ts">
import type { GradientValidationWarning } from '@gradator/core';
import type { GradientSerializeError } from '@gradator/css';
import { Check, CircleAlert, Copy, FileCode2, TriangleAlert } from '@lucide/vue';
import { ref } from 'vue';

export type CssOutputMode = 'declaration' | 'function';

interface CssOutputPanelProps {
  mode: CssOutputMode;
  outputText: string | null;
  errors: readonly GradientSerializeError[];
  warnings: readonly GradientValidationWarning[];
  copyStatus: 'idle' | 'copied' | 'fallback';
  copyMessage: string;
}

defineProps<CssOutputPanelProps>();

const emit = defineEmits<{
  'update:mode': [mode: CssOutputMode];
  copy: [];
  'open:css-import': [];
}>();

const codeRef = ref<HTMLElement | null>(null);

function formatWarningDescription(warning: GradientValidationWarning): string {
  switch (warning.code) {
    case 'DEGENERATE_REPEATING_INTERVAL':
      return 'Repeating の基準周期幅が 0 以下です。Stop の位置範囲を広げると繰り返しパターンが描画されます。';
    case 'UNORDERED_STOPS':
      return 'Stop の位置が昇順ではありません（CSS の Color Stop Fixup ルールに従って描画されます）。';
    case 'UNNORMALIZED_ANGLE':
      return '角度が 0〜360deg の標準範囲外です。';
    case 'COLOR_CHANNEL_OUT_OF_RANGE':
      return '色チャンネルが標準範囲外です。';
    case 'COLOR_HINT_OUT_OF_RANGE':
      return 'Color hint が前後 Stop の範囲外です。';
    default:
      return warning.message;
  }
}

function selectOutputText(): void {
  const el = codeRef.value;
  if (!el || typeof window === 'undefined') {
    return;
  }
  const selection = window.getSelection();
  if (!selection) {
    return;
  }
  const range = document.createRange();
  range.selectNodeContents(el);
  selection.removeAllRanges();
  selection.addRange(range);
}

defineExpose({
  selectOutputText,
});
</script>

<template>
  <section class="css-output" aria-label="CSS 出力">
    <div class="css-output__header">
      <div class="css-output__title-row">
        <h2 class="css-output__title">CSS 出力</h2>
        <div class="css-output__modes" role="group" aria-label="CSS 出力形式">
          <button
            type="button"
            class="css-output__mode-btn"
            :aria-pressed="mode === 'declaration'"
            data-testid="css-mode-declaration"
            @click="emit('update:mode', 'declaration')"
          >
            CSS宣言
          </button>
          <button
            type="button"
            class="css-output__mode-btn"
            :aria-pressed="mode === 'function'"
            data-testid="css-mode-function"
            @click="emit('update:mode', 'function')"
          >
            関数のみ
          </button>
        </div>
      </div>

      <div class="css-output__actions">
        <button
          type="button"
          class="ui-button ui-button--compact"
          data-testid="panel-open-css-import"
          @click="emit('open:css-import')"
        >
          <FileCode2 :size="15" class="ui-icon" aria-hidden="true" />
          <span>CSSインポート</span>
        </button>

        <button
          type="button"
          class="ui-button ui-button--compact ui-button--accent"
          :disabled="outputText === null || errors.length > 0"
          data-testid="panel-copy-css"
          @click="emit('copy')"
        >
          <Check v-if="copyStatus === 'copied'" :size="16" class="ui-icon" aria-hidden="true" />
          <Copy v-else :size="16" class="ui-icon" aria-hidden="true" />
          <span>{{ copyStatus === 'copied' ? 'コピーしました' : 'CSSをコピー' }}</span>
        </button>
      </div>
    </div>

    <div v-if="errors.length > 0" class="css-output__errors" role="alert" data-testid="css-errors">
      <p class="css-output__status-title">
        <CircleAlert :size="16" class="ui-icon" aria-hidden="true" />
        <span>シリアライズエラー（コピーできません）</span>
      </p>
      <ul class="css-output__issue-list">
        <li v-for="(error, index) in errors" :key="`${error.code}-${index}`">
          <code>{{ error.code }}</code>: {{ error.message }}
        </li>
      </ul>
    </div>

    <pre v-else class="css-output__code-box"><code
      ref="codeRef"
      class="css-output__code"
      data-testid="gradient-css"
    >{{ outputText }}</code></pre>

    <p
      v-if="copyMessage"
      class="css-output__feedback"
      :class="{
        'css-output__feedback--success': copyStatus === 'copied',
        'css-output__feedback--fallback': copyStatus === 'fallback',
      }"
      role="status"
      aria-live="polite"
      data-testid="copy-feedback"
    >
      {{ copyMessage }}
    </p>

    <div
      v-if="warnings.length > 0"
      class="css-output__warnings"
      role="status"
      data-testid="css-warnings"
    >
      <p class="css-output__status-title">
        <TriangleAlert :size="16" class="ui-icon" aria-hidden="true" />
        <span>警告 ({{ warnings.length }})</span>
      </p>
      <ul class="css-output__issue-list">
        <li v-for="(warning, index) in warnings" :key="`${warning.code}-${index}`">
          <code>{{ warning.code }}</code>: {{ formatWarningDescription(warning) }}
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.css-output {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  padding: var(--space-md);
  background-color: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  min-width: 0;
}

.css-output__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
}

.css-output__title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-sm);
}

.css-output__actions {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-xs);
}

.css-output__title {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--color-text-muted);
}

.css-output__modes {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
}

.css-output__mode-btn {
  min-height: 1.625rem;
  padding: 0 var(--space-sm);
  border: 0;
  border-radius: var(--radius-xs);
  background-color: transparent;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  font-weight: 500;
  cursor: pointer;
}

.css-output__mode-btn[aria-pressed='true'] {
  background-color: var(--color-control);
  color: var(--color-text);
}

.css-output__code-box {
  margin: 0;
  padding: var(--space-md);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-canvas);
  overflow-x: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}

.css-output__code {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  line-height: 1.6;
  color: var(--color-text);
}

.css-output__feedback {
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
}

.css-output__feedback--success {
  background-color: var(--color-success-subtle);
  color: var(--color-success);
}

.css-output__feedback--fallback {
  background-color: var(--color-warning-subtle);
  color: var(--color-warning);
}

.css-output__errors,
.css-output__warnings {
  padding: var(--space-sm);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
}

.css-output__errors {
  background-color: var(--color-danger-subtle);
  border: 1px solid rgb(248 113 113 / 0.35);
  color: var(--color-danger);
}

.css-output__warnings {
  background-color: var(--color-warning-subtle);
  border: 1px solid rgb(251 191 36 / 0.35);
  color: var(--color-warning);
}

.css-output__status-title {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  margin: 0 0 var(--space-2xs);
  font-weight: 600;
}

.css-output__issue-list {
  margin: 0;
  padding-left: var(--space-lg);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

@media (pointer: coarse) {
  .css-output__mode-btn {
    min-height: var(--size-touch-target);
  }
}
</style>
