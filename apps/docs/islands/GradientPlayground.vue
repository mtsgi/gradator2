<script lang="ts">
export const client = 'only';
</script>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { CssColorFormat } from '@gradator/css';
import { copyTextToClipboard } from '../src/clipboard.ts';
import {
  DEFAULT_PLAYGROUND_SETTINGS,
  PLAYGROUND_SAMPLES,
  evaluateCssInput,
  evaluateJsonInput,
  formatSpanExcerpt,
  type PlaygroundLocale,
  type PlaygroundParseMode,
  type PlaygroundSerializeSettings,
} from '../src/playground-engine.ts';

const props = withDefaults(
  defineProps<{
    locale?: PlaygroundLocale;
  }>(),
  {
    locale: 'ja',
  },
);

const firstSample = PLAYGROUND_SAMPLES[0]!;

const activeDirection = ref<'css-to-json' | 'json-to-css'>('css-to-json');
const selectedSampleId = ref<string>(firstSample.id);
const parseMode = ref<PlaygroundParseMode>(firstSample.parseMode);
const cssInput = ref<string>(firstSample.css);

const colorFormat = ref<CssColorFormat>(DEFAULT_PLAYGROUND_SETTINGS.colorFormat);
const precisionOption = ref<string>('null');
const asDeclaration = ref<boolean>(DEFAULT_PLAYGROUND_SETTINGS.asDeclaration);
const declarationProperty = ref<string>(DEFAULT_PLAYGROUND_SETTINGS.property);
const includeSemicolon = ref<boolean>(DEFAULT_PLAYGROUND_SETTINGS.includeSemicolon);
const applyNormalize = ref<boolean>(DEFAULT_PLAYGROUND_SETTINGS.applyNormalize);
const sortStops = ref<boolean>(DEFAULT_PLAYGROUND_SETTINGS.sortStops);

const initialResult = evaluateCssInput(
  firstSample.css,
  firstSample.parseMode,
  DEFAULT_PLAYGROUND_SETTINGS,
);
const jsonInput = ref<string>(initialResult.gradientJson);

const copyFeedback = ref<string>('');
const copyFeedbackKind = ref<'success' | 'error'>('success');
let copyTimer: ReturnType<typeof setTimeout> | null = null;

const labels = computed(() =>
  props.locale === 'en'
    ? {
        title: 'Interactive Gradient Playground',
        subtitle:
          'Runs real @gradator/core and @gradator/css directly in the browser (no arbitrary JS/TS execution).',
        tabCssToJson: 'CSS → Gradient JSON',
        tabJsonToCss: 'Gradient JSON → CSS',
        sampleLabel: 'Sample preset',
        resetButton: 'Reset',
        parseModeLabel: 'Parse mode',
        parseAuto: 'Auto',
        parseFunction: 'Function (parseGradient)',
        parseDeclaration: 'Declaration (parseDeclaration)',
        cssInputLabel: 'CSS input',
        jsonInputLabel: 'Gradient JSON input (validated as unknown)',
        syncToJson: 'Load into JSON editor',
        syncToCss: 'Load CSS into parser',
        optionsSummary: 'Serializer & Normalization options',
        colorFormat: 'Color format',
        precision: 'Precision',
        precisionNone: 'None (exact)',
        outputKind: 'Output format',
        outputFunction: 'Function only',
        outputDeclaration: 'CSS declaration',
        propertyLabel: 'Property',
        semicolonLabel: 'Include trailing ;',
        normalizeLabel: 'Run normalizeGradient()',
        sortStopsLabel: 'sortStops: true',
        previewTitle: 'Live CSS Preview',
        previewUnavailable: 'Preview unavailable until errors are resolved.',
        outputCssTitle: 'Serialized CSS Output',
        outputJsonTitle: 'Parsed Gradient Model JSON',
        copyCss: 'Copy CSS',
        copyJson: 'Copy JSON',
        copiedCss: 'Copied CSS output.',
        copiedJson: 'Copied JSON output.',
        copyFailed: 'Copy failed. Select the text manually.',
        statusOk: 'Valid',
        statusError: 'Error',
        warningsHeading: 'Warnings',
        errorsHeading: 'Errors',
        noDiagnostics: 'No errors or warnings.',
        declMetaPrefix: 'Parsed declaration metadata (not stored in Gradient model):',
      }
    : {
        title: 'インタラクティブ Playground',
        subtitle:
          'ブラウザ上で実際の @gradator/core と @gradator/css を直接実行します（任意の JS/TS コード実行は行いません）。',
        tabCssToJson: 'CSS → Gradient JSON',
        tabJsonToCss: 'Gradient JSON → CSS',
        sampleLabel: 'サンプル切替',
        resetButton: 'リセット',
        parseModeLabel: '解析モード',
        parseAuto: '自動判定',
        parseFunction: '関数単体 (parseGradient)',
        parseDeclaration: 'CSS宣言 (parseDeclaration)',
        cssInputLabel: 'CSS 入力',
        jsonInputLabel: 'Gradient JSON 入力（unknown として厳格検証）',
        syncToJson: 'この JSON を編集タブへ送る',
        syncToCss: 'この CSS を解析タブへ送る',
        optionsSummary: 'Serializer・正規化オプション',
        colorFormat: '色形式',
        precision: '小数桁丸め (precision)',
        precisionNone: '丸めなし (null)',
        outputKind: '出力形式',
        outputFunction: '関数のみ',
        outputDeclaration: 'CSS 宣言',
        propertyLabel: 'プロパティ名',
        semicolonLabel: '末尾 ; を付与',
        normalizeLabel: 'normalizeGradient() を適用',
        sortStopsLabel: 'sortStops: true',
        previewTitle: 'リアルタイム CSS プレビュー',
        previewUnavailable: 'エラーが解消されるまでプレビューは表示されません。',
        outputCssTitle: 'Serializer CSS 出力',
        outputJsonTitle: 'Gradient モデル JSON',
        copyCss: 'CSS をコピー',
        copyJson: 'JSON をコピー',
        copiedCss: 'CSS 出力をコピーしました。',
        copiedJson: 'JSON をコピーしました。',
        copyFailed: 'コピーに失敗しました。テキストを手動選択してください。',
        statusOk: '有効',
        statusError: 'エラー',
        warningsHeading: '警告 (Warnings)',
        errorsHeading: 'エラー (Errors)',
        noDiagnostics: 'エラー・警告はありません。',
        declMetaPrefix: '宣言メタ情報（Gradient モデルには保持されません）:',
      },
);

const serializeSettings = computed<PlaygroundSerializeSettings>(() => ({
  colorFormat: colorFormat.value,
  precision: precisionOption.value === 'null' ? null : Number(precisionOption.value),
  asDeclaration: asDeclaration.value,
  property: declarationProperty.value,
  includeSemicolon: includeSemicolon.value,
  applyNormalize: applyNormalize.value,
  sortStops: applyNormalize.value && sortStops.value,
}));

const evaluation = computed(() => {
  if (activeDirection.value === 'css-to-json') {
    return evaluateCssInput(cssInput.value, parseMode.value, serializeSettings.value);
  }
  return evaluateJsonInput(jsonInput.value, serializeSettings.value);
});

const formattedErrors = computed(() =>
  evaluation.value.errors.map((err) => ({
    ...err,
    location:
      activeDirection.value === 'css-to-json' ? formatSpanExcerpt(cssInput.value, err.span) : null,
  })),
);

const formattedWarnings = computed(() =>
  evaluation.value.warnings.map((warn) => ({
    ...warn,
    location:
      activeDirection.value === 'css-to-json' ? formatSpanExcerpt(cssInput.value, warn.span) : null,
  })),
);

function applySample(sampleId: string): void {
  const sample = PLAYGROUND_SAMPLES.find((item) => item.id === sampleId) ?? firstSample;
  selectedSampleId.value = sample.id;
  parseMode.value = sample.parseMode;
  cssInput.value = sample.css;
  activeDirection.value = 'css-to-json';
  const evaluated = evaluateCssInput(sample.css, sample.parseMode, serializeSettings.value);
  if (evaluated.gradientJson) {
    jsonInput.value = evaluated.gradientJson;
  }
}

function handleSampleChange(event: Event): void {
  const target = event.target as HTMLSelectElement | null;
  if (target) {
    applySample(target.value);
  }
}

function resetPlayground(): void {
  colorFormat.value = DEFAULT_PLAYGROUND_SETTINGS.colorFormat;
  precisionOption.value = 'null';
  asDeclaration.value = DEFAULT_PLAYGROUND_SETTINGS.asDeclaration;
  declarationProperty.value = DEFAULT_PLAYGROUND_SETTINGS.property;
  includeSemicolon.value = DEFAULT_PLAYGROUND_SETTINGS.includeSemicolon;
  applyNormalize.value = DEFAULT_PLAYGROUND_SETTINGS.applyNormalize;
  sortStops.value = DEFAULT_PLAYGROUND_SETTINGS.sortStops;
  applySample(firstSample.id);
}

function openJsonEditorFromCurrent(): void {
  if (evaluation.value.gradientJson) {
    jsonInput.value = evaluation.value.gradientJson;
  }
  activeDirection.value = 'json-to-css';
}

function openCssParserFromCurrent(): void {
  if (evaluation.value.outputCss) {
    cssInput.value = evaluation.value.outputCss;
    parseMode.value = asDeclaration.value ? 'declaration' : 'function';
  }
  activeDirection.value = 'css-to-json';
}

function setFeedback(message: string, status: 'success' | 'error'): void {
  copyFeedback.value = message;
  copyFeedbackKind.value = status;
  if (copyTimer) {
    clearTimeout(copyTimer);
  }
  copyTimer = setTimeout(() => {
    copyFeedback.value = '';
  }, 2400);
}

async function copyText(text: string | null, kind: 'css' | 'json'): Promise<void> {
  if (!text) {
    return;
  }
  const copied = await copyTextToClipboard(text);
  if (copied) {
    setFeedback(kind === 'css' ? labels.value.copiedCss : labels.value.copiedJson, 'success');
  } else {
    setFeedback(labels.value.copyFailed, 'error');
  }
}
</script>

<template>
  <section class="g2-playground" data-testid="gradient-playground" :aria-label="labels.title">
    <div class="g2-pg-header">
      <div>
        <h2 class="g2-pg-title">{{ labels.title }}</h2>
        <p class="g2-pg-subtitle">{{ labels.subtitle }}</p>
      </div>
      <div class="g2-pg-toolbar">
        <label class="g2-pg-field g2-pg-field--inline">
          <span class="g2-pg-label">{{ labels.sampleLabel }}</span>
          <select
            class="g2-pg-select"
            data-testid="pg-sample-select"
            :value="selectedSampleId"
            @change="handleSampleChange"
          >
            <option v-for="sample in PLAYGROUND_SAMPLES" :key="sample.id" :value="sample.id">
              {{ sample.label[props.locale] }}
            </option>
          </select>
        </label>
        <button type="button" class="g2-pg-btn" data-testid="pg-reset-btn" @click="resetPlayground">
          {{ labels.resetButton }}
        </button>
      </div>
    </div>

    <div class="g2-pg-tabs" role="tablist" :aria-label="labels.title">
      <button
        type="button"
        role="tab"
        class="g2-pg-tab"
        data-testid="pg-tab-css"
        :aria-selected="activeDirection === 'css-to-json'"
        :class="{ 'is-active': activeDirection === 'css-to-json' }"
        @click="activeDirection = 'css-to-json'"
      >
        {{ labels.tabCssToJson }}
      </button>
      <button
        type="button"
        role="tab"
        class="g2-pg-tab"
        data-testid="pg-tab-json"
        :aria-selected="activeDirection === 'json-to-css'"
        :class="{ 'is-active': activeDirection === 'json-to-css' }"
        @click="activeDirection = 'json-to-css'"
      >
        {{ labels.tabJsonToCss }}
      </button>
    </div>

    <div class="g2-pg-grid">
      <div class="g2-pg-pane">
        <template v-if="activeDirection === 'css-to-json'">
          <div class="g2-pg-row">
            <label class="g2-pg-field">
              <span class="g2-pg-label">{{ labels.parseModeLabel }}</span>
              <select v-model="parseMode" class="g2-pg-select" data-testid="pg-parse-mode">
                <option value="auto">{{ labels.parseAuto }}</option>
                <option value="function">{{ labels.parseFunction }}</option>
                <option value="declaration">{{ labels.parseDeclaration }}</option>
              </select>
            </label>
          </div>
          <label class="g2-pg-field">
            <span class="g2-pg-label">{{ labels.cssInputLabel }}</span>
            <textarea
              v-model="cssInput"
              class="g2-pg-textarea"
              data-testid="pg-css-input"
              rows="5"
              spellcheck="false"
            />
          </label>
          <div class="g2-pg-actions">
            <button
              type="button"
              class="g2-pg-btn"
              data-testid="pg-send-to-json"
              :disabled="!evaluation.ok"
              @click="openJsonEditorFromCurrent"
            >
              {{ labels.syncToJson }}
            </button>
          </div>
        </template>

        <template v-else>
          <label class="g2-pg-field">
            <span class="g2-pg-label">{{ labels.jsonInputLabel }}</span>
            <textarea
              v-model="jsonInput"
              class="g2-pg-textarea g2-pg-textarea--tall"
              data-testid="pg-json-input"
              rows="12"
              spellcheck="false"
            />
          </label>
          <div class="g2-pg-actions">
            <button
              type="button"
              class="g2-pg-btn"
              data-testid="pg-send-to-css"
              :disabled="!evaluation.ok"
              @click="openCssParserFromCurrent"
            >
              {{ labels.syncToCss }}
            </button>
          </div>
        </template>

        <details class="g2-pg-options" open>
          <summary class="g2-pg-options-summary">{{ labels.optionsSummary }}</summary>
          <div class="g2-pg-options-grid">
            <label class="g2-pg-field">
              <span class="g2-pg-label">{{ labels.colorFormat }}</span>
              <select v-model="colorFormat" class="g2-pg-select" data-testid="pg-color-format">
                <option value="modern">modern (rgb / hsl)</option>
                <option value="legacy">legacy (rgba / hsla)</option>
              </select>
            </label>

            <label class="g2-pg-field">
              <span class="g2-pg-label">{{ labels.precision }}</span>
              <select v-model="precisionOption" class="g2-pg-select" data-testid="pg-precision">
                <option value="null">{{ labels.precisionNone }}</option>
                <option value="0">0</option>
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="4">4</option>
              </select>
            </label>

            <label class="g2-pg-checkbox">
              <input v-model="asDeclaration" type="checkbox" data-testid="pg-as-declaration" />
              <span>{{ labels.outputDeclaration }}</span>
            </label>

            <label v-if="asDeclaration" class="g2-pg-field">
              <span class="g2-pg-label">{{ labels.propertyLabel }}</span>
              <input
                v-model="declarationProperty"
                type="text"
                class="g2-pg-input"
                data-testid="pg-property-input"
                spellcheck="false"
              />
            </label>

            <label v-if="asDeclaration" class="g2-pg-checkbox">
              <input v-model="includeSemicolon" type="checkbox" data-testid="pg-semicolon" />
              <span>{{ labels.semicolonLabel }}</span>
            </label>

            <label class="g2-pg-checkbox">
              <input v-model="applyNormalize" type="checkbox" data-testid="pg-normalize" />
              <span>{{ labels.normalizeLabel }}</span>
            </label>

            <label v-if="applyNormalize" class="g2-pg-checkbox">
              <input v-model="sortStops" type="checkbox" data-testid="pg-sort-stops" />
              <span>{{ labels.sortStopsLabel }}</span>
            </label>
          </div>
        </details>
      </div>

      <div class="g2-pg-pane">
        <div class="g2-pg-preview-card">
          <div class="g2-pg-card-head">
            <span class="g2-pg-card-title">{{ labels.previewTitle }}</span>
            <span
              class="g2-pg-badge"
              data-testid="pg-status-badge"
              :class="evaluation.ok ? 'is-ok' : 'is-error'"
            >
              {{ evaluation.ok ? labels.statusOk : labels.statusError }}
            </span>
          </div>
          <div class="g2-pg-preview-frame g2-checkerboard">
            <div
              v-if="evaluation.ok && evaluation.previewCss"
              class="g2-pg-preview-fill"
              data-testid="pg-preview-box"
              :style="{ backgroundImage: evaluation.previewCss }"
            />
            <div v-else class="g2-pg-preview-empty" data-testid="pg-preview-empty">
              {{ labels.previewUnavailable }}
            </div>
          </div>
          <p
            v-if="evaluation.ok && evaluation.declarationMeta"
            class="g2-pg-decl-meta"
            data-testid="pg-decl-meta"
          >
            {{ labels.declMetaPrefix }}
            <code>{{ evaluation.declarationMeta.property }}</code>
            <code v-if="evaluation.declarationMeta.important"> !important</code>
          </p>
        </div>

        <div class="g2-pg-output-card">
          <div class="g2-pg-card-head">
            <span class="g2-pg-card-title">{{ labels.outputCssTitle }}</span>
            <button
              type="button"
              class="g2-pg-btn g2-pg-btn--sm"
              data-testid="pg-copy-css"
              :disabled="!evaluation.ok || !evaluation.outputCss"
              @click="copyText(evaluation.outputCss, 'css')"
            >
              {{ labels.copyCss }}
            </button>
          </div>
          <pre
            class="g2-pg-code"
            data-testid="pg-css-output"
          ><code>{{ evaluation.ok && evaluation.outputCss ? evaluation.outputCss : '—' }}</code></pre>
        </div>

        <div class="g2-pg-output-card">
          <div class="g2-pg-card-head">
            <span class="g2-pg-card-title">{{ labels.outputJsonTitle }}</span>
            <button
              type="button"
              class="g2-pg-btn g2-pg-btn--sm"
              data-testid="pg-copy-json"
              :disabled="!evaluation.ok || !evaluation.gradientJson"
              @click="copyText(evaluation.gradientJson, 'json')"
            >
              {{ labels.copyJson }}
            </button>
          </div>
          <pre
            class="g2-pg-code g2-pg-code--json"
            data-testid="pg-json-output"
          ><code>{{ evaluation.ok ? evaluation.gradientJson : '—' }}</code></pre>
        </div>

        <p
          v-if="copyFeedback"
          class="g2-pg-feedback"
          :class="copyFeedbackKind === 'error' ? 'is-error' : 'is-success'"
          :data-copy-status="copyFeedbackKind"
          role="status"
          aria-live="polite"
          data-testid="pg-copy-feedback"
        >
          {{ copyFeedback }}
        </p>

        <div class="g2-pg-diagnostics" data-testid="pg-diagnostics">
          <div v-if="formattedErrors.length > 0" class="g2-pg-diag-group is-error" role="alert">
            <strong class="g2-pg-diag-heading"
              >{{ labels.errorsHeading }} ({{ formattedErrors.length }})</strong
            >
            <ul class="g2-pg-diag-list">
              <li
                v-for="(err, idx) in formattedErrors"
                :key="`err-${idx}`"
                data-testid="pg-error-item"
              >
                <code class="g2-pg-diag-code">{{ err.code }}</code>
                <span v-if="err.path" class="g2-pg-diag-path">{{ err.path }}</span>
                <span v-if="err.location" class="g2-pg-diag-loc">
                  L{{ err.location.line }}:{{ err.location.column }}
                </span>
                <span class="g2-pg-diag-msg">{{ err.message }}</span>
              </li>
            </ul>
          </div>

          <div v-if="formattedWarnings.length > 0" class="g2-pg-diag-group is-warning">
            <strong class="g2-pg-diag-heading"
              >{{ labels.warningsHeading }} ({{ formattedWarnings.length }})</strong
            >
            <ul class="g2-pg-diag-list">
              <li
                v-for="(warn, idx) in formattedWarnings"
                :key="`warn-${idx}`"
                data-testid="pg-warning-item"
              >
                <code class="g2-pg-diag-code">{{ warn.code }}</code>
                <span v-if="warn.path" class="g2-pg-diag-path">{{ warn.path }}</span>
                <span v-if="warn.location" class="g2-pg-diag-loc">
                  L{{ warn.location.line }}:{{ warn.location.column }}
                </span>
                <span class="g2-pg-diag-msg">{{ warn.message }}</span>
              </li>
            </ul>
          </div>

          <p
            v-if="formattedErrors.length === 0 && formattedWarnings.length === 0"
            class="g2-pg-diag-clean"
          >
            {{ labels.noDiagnostics }}
          </p>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.g2-playground {
  border: 1px solid var(--g2-border);
  border-radius: 10px;
  background: var(--g2-surface-subtle);
  color: var(--g2-text);
  padding: 1rem;
  margin: 1.25rem 0;
  max-width: 100%;
  box-sizing: border-box;
}

.g2-pg-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: 0.75rem;
  padding-bottom: 0.75rem;
  border-bottom: 1px solid var(--g2-border);
}

.g2-pg-title {
  margin: 0;
  font-size: 1.125rem;
  font-weight: 600;
}

.g2-pg-subtitle {
  margin: 0.25rem 0 0;
  font-size: 0.875rem;
  color: var(--g2-text-muted);
}

.g2-pg-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.5rem;
}

.g2-pg-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin: 0.875rem 0;
}

.g2-pg-tab {
  min-height: 44px;
  padding: 0.5rem 0.875rem;
  border-radius: 6px;
  border: 1px solid var(--g2-border);
  background: var(--g2-surface);
  color: var(--g2-text);
  font-size: 0.875rem;
  font-weight: 500;
  cursor: pointer;
}

.g2-pg-tab.is-active {
  border-color: var(--g2-accent);
  background: var(--g2-accent-subtle);
  color: var(--g2-accent);
}

.g2-pg-tab:focus-visible,
.g2-pg-btn:focus-visible,
.g2-pg-select:focus-visible,
.g2-pg-input:focus-visible,
.g2-pg-textarea:focus-visible {
  outline: 2px solid var(--g2-accent);
  outline-offset: 2px;
}

.g2-pg-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 1rem;
}

@media (min-width: 900px) {
  .g2-pg-grid {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
}

.g2-pg-pane {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-width: 0;
}

.g2-pg-field {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  min-width: 0;
}

.g2-pg-field--inline {
  min-width: 210px;
}

.g2-pg-label {
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--g2-text-muted);
}

.g2-pg-select,
.g2-pg-input,
.g2-pg-textarea {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--g2-border);
  border-radius: 6px;
  background: var(--g2-surface);
  color: var(--g2-text);
  font-size: 0.875rem;
  padding: 0.5rem 0.625rem;
}

.g2-pg-select,
.g2-pg-input {
  min-height: 44px;
}

.g2-pg-textarea {
  font-family: var(--blume-font-mono);
  line-height: 1.5;
  resize: vertical;
}

.g2-pg-textarea--tall {
  min-height: 220px;
}

.g2-pg-btn {
  min-height: 44px;
  padding: 0.5rem 0.875rem;
  border-radius: 6px;
  border: 1px solid var(--g2-border-strong);
  background: var(--g2-control);
  color: var(--g2-text);
  font-size: 0.875rem;
  font-weight: 500;
  cursor: pointer;
}

.g2-pg-btn--sm {
  min-height: 36px;
  padding: 0.35rem 0.75rem;
  font-size: 0.8125rem;
}

.g2-pg-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.g2-pg-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.g2-pg-options {
  border: 1px solid var(--g2-border);
  border-radius: 8px;
  padding: 0.75rem;
  background: var(--g2-surface);
}

.g2-pg-options-summary {
  cursor: pointer;
  font-size: 0.875rem;
  font-weight: 600;
}

.g2-pg-options-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 0.625rem;
  margin-top: 0.75rem;
}

.g2-pg-checkbox {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 40px;
  font-size: 0.875rem;
  cursor: pointer;
}

.g2-pg-preview-card,
.g2-pg-output-card {
  border: 1px solid var(--g2-border);
  border-radius: 8px;
  background: var(--g2-surface);
  padding: 0.75rem;
  min-width: 0;
}

.g2-pg-card-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.5rem;
}

.g2-pg-card-title {
  font-size: 0.875rem;
  font-weight: 600;
}

.g2-pg-badge {
  display: inline-flex;
  align-items: center;
  padding: 0.15rem 0.5rem;
  border-radius: 9999px;
  font-size: 0.75rem;
  font-weight: 600;
}

.g2-pg-badge.is-ok {
  background: var(--g2-success-subtle);
  color: var(--g2-success);
}

.g2-pg-badge.is-error {
  background: var(--g2-danger-subtle);
  color: var(--g2-danger);
}

.g2-pg-preview-frame {
  border-radius: 6px;
  border: 1px solid var(--g2-border);
  height: 156px;
  overflow: hidden;
  position: relative;
}

.g2-pg-preview-fill {
  width: 100%;
  height: 100%;
}

.g2-pg-preview-empty {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  text-align: center;
  font-size: 0.875rem;
  color: var(--g2-text-muted);
  background: var(--g2-surface-subtle);
}

.g2-pg-decl-meta {
  margin: 0.5rem 0 0;
  font-size: 0.8125rem;
  color: var(--g2-text-muted);
}

.g2-pg-code {
  margin: 0;
  padding: 0.625rem;
  border-radius: 6px;
  background: var(--blume-code-background);
  font-family: var(--blume-font-mono);
  font-size: 0.8125rem;
  line-height: 1.5;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-word;
}

.g2-pg-code--json {
  max-height: 220px;
  overflow-y: auto;
}

.g2-pg-feedback {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--g2-success);
}

.g2-pg-feedback.is-error {
  color: var(--g2-danger);
}

.g2-pg-diagnostics {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.g2-pg-diag-group {
  border-radius: 8px;
  padding: 0.625rem 0.75rem;
  font-size: 0.8125rem;
}

.g2-pg-diag-group.is-error {
  border: 1px solid var(--g2-danger);
  background: var(--g2-danger-subtle);
}

.g2-pg-diag-group.is-warning {
  border: 1px solid var(--g2-warning);
  background: var(--g2-warning-subtle);
}

.g2-pg-diag-heading {
  display: block;
  margin-bottom: 0.375rem;
}

.g2-pg-diag-list {
  margin: 0;
  padding-left: 1.125rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.g2-pg-diag-code {
  font-family: var(--blume-font-mono);
  font-weight: 600;
  margin-right: 0.375rem;
}

.g2-pg-diag-path,
.g2-pg-diag-loc {
  font-family: var(--blume-font-mono);
  font-size: 0.75rem;
  opacity: 0.9;
  margin-right: 0.375rem;
}

.g2-pg-diag-clean {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--g2-text-muted);
}
</style>
