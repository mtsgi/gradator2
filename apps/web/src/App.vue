<script setup lang="ts">
import {
  getCorePackageInfo,
  isGradientKind,
  srgb,
  type Color,
  type ColorStop,
} from '@gradator/core';
import { getCssPackageInfo } from '@gradator/css';
import { ConfigProvider } from 'reka-ui';
import { computed, ref } from 'vue';
import UiColorArea2d from './components/ui/UiColorArea2d.vue';
import UiColorPicker, { type ColorPickerEventMeta } from './components/ui/UiColorPicker.vue';
import UiDialog from './components/ui/UiDialog.vue';
import UiNumberField from './components/ui/UiNumberField.vue';
import UiSelect, { type UiSelectOption } from './components/ui/UiSelect.vue';
import UiSlider from './components/ui/UiSlider.vue';
import UiSwitch from './components/ui/UiSwitch.vue';
import {
  useGradientState,
  type GradientStateOperationResult,
} from './composables/useGradientState.ts';

const coreInfo = getCorePackageInfo();
const cssInfo = getCssPackageInfo();

const {
  gradient,
  commitCount,
  lastOperationError,
  validation,
  declaration,
  serializedCss,
  functionName,
  colorStops,
  angleDegrees,
  commitPending,
  cancelPending,
  setKind,
  setRepeating,
  setAngleDegrees,
  setStopColor,
  setStopPosition,
} = useGradientState();

const isInspectorOpen = ref(false);
const MAX_TRACKED_GESTURES = 64;
const gestureTransactionIds = new Map<number, number>();

const kindOptions: readonly UiSelectOption[] = coreInfo.supportedKinds.map((kind) => ({
  value: kind,
  label: `${kind}-gradient`,
}));

const isAngleSupported = computed(() => angleDegrees.value !== null);
const activeAngleValue = computed(() => angleDegrees.value ?? 0);

const previewBoxStyle = computed(() => ({
  backgroundImage: serializedCss.value ?? 'none',
}));

const declarationText = computed(() =>
  declaration.value.ok
    ? declaration.value.css
    : declaration.value.errors.map((error) => `${error.code}: ${error.message}`).join('\n'),
);

function getStopLabel(stop: ColorStop, index: number): string {
  if (index === 0) {
    return 'Start Stop';
  }
  if (index === colorStops.value.length - 1) {
    return 'End Stop';
  }
  return `Stop ${stop.id}`;
}

function getStopPositionPercent(stop: ColorStop): number {
  if (stop.position?.unit === '%') {
    return stop.position.value;
  }
  return 0;
}

function getStopColorOperationKey(stopId: string, meta: ColorPickerEventMeta): string {
  const targetStopId = meta.sessionKey ?? stopId;
  return `stop-color:${targetStopId}:${meta.source}`;
}

function recordGestureTransaction(gestureId: number, result: GradientStateOperationResult): void {
  if (!result.ok || result.transactionId === undefined || gestureTransactionIds.has(gestureId)) {
    return;
  }
  gestureTransactionIds.set(gestureId, result.transactionId);
  if (gestureTransactionIds.size > MAX_TRACKED_GESTURES) {
    const oldest = gestureTransactionIds.keys().next().value;
    if (oldest !== undefined) {
      gestureTransactionIds.delete(oldest);
    }
  }
}

function commitOperation(operationKey: string, gestureId: number): void {
  const transactionId = gestureTransactionIds.get(gestureId);
  if (transactionId === undefined) {
    return;
  }
  commitPending({ operationKey, transactionId });
}

function cancelOperation(operationKey: string, gestureId: number): void {
  const transactionId = gestureTransactionIds.get(gestureId);
  if (transactionId === undefined) {
    return;
  }
  cancelPending({ operationKey, transactionId });
}

function handleKindChange(nextKind: string): void {
  if (isGradientKind(nextKind)) {
    setKind(nextKind);
  }
}

function handleAngleSliderUpdate(nextDegrees: number, gestureId: number): void {
  const transactionId = gestureTransactionIds.get(gestureId);
  const result = setAngleDegrees(nextDegrees, {
    commit: false,
    operationKey: 'set-angle',
    transactionId,
  });
  recordGestureTransaction(gestureId, result);
}

function handleAngleSliderCommit(_value: number, gestureId: number): void {
  commitOperation('set-angle', gestureId);
}

function handleAngleSliderCancel(gestureId: number): void {
  cancelOperation('set-angle', gestureId);
}

function handleAngleNumberUpdate(nextDegrees: number): void {
  setAngleDegrees(nextDegrees, { commit: true });
}

function handleStopColorUpdate(stopId: string, nextColor: Color, meta: ColorPickerEventMeta): void {
  const targetStopId = meta.sessionKey ?? stopId;
  const operationKey = getStopColorOperationKey(stopId, meta);
  const transactionId = gestureTransactionIds.get(meta.gestureId);
  const result = setStopColor(targetStopId, nextColor, {
    commit: false,
    operationKey,
    transactionId,
  });
  recordGestureTransaction(meta.gestureId, result);
}

function handleStopColorCommit(
  stopId: string,
  _nextColor: Color,
  meta: ColorPickerEventMeta,
): void {
  commitOperation(getStopColorOperationKey(stopId, meta), meta.gestureId);
}

function handleStopColorCancel(stopId: string, meta: ColorPickerEventMeta): void {
  cancelOperation(getStopColorOperationKey(stopId, meta), meta.gestureId);
}

function handleStopPositionUpdate(stopId: string, nextPercent: number, gestureId: number): void {
  const operationKey = `stop-position:${stopId}`;
  const transactionId = gestureTransactionIds.get(gestureId);
  const result = setStopPosition(stopId, nextPercent, {
    commit: false,
    operationKey,
    transactionId,
  });
  recordGestureTransaction(gestureId, result);
}

function handleStopPositionCommit(stopId: string, _value: number, gestureId: number): void {
  commitOperation(`stop-position:${stopId}`, gestureId);
}

function handleStopPositionCancel(stopId: string, gestureId: number): void {
  cancelOperation(`stop-position:${stopId}`, gestureId);
}
</script>

<template>
  <ConfigProvider dir="ltr">
    <main class="app-shell">
      <header class="app-header">
        <div>
          <h1 class="app-title">Gradator 2</h1>
          <p class="app-subtitle">Reka UI Foundation PoC</p>
        </div>

        <UiDialog
          v-model:open="isInspectorOpen"
          title="CSS 出力・モデル診断"
          description="@gradator/core のバリデーション結果と @gradator/css のシリアライズ出力を確認します。"
        >
          <template #trigger>
            <button type="button" class="ui-button ui-button--accent">CSS・診断を表示</button>
          </template>

          <div class="inspector-section">
            <h2 class="inspector-heading">CSS Declaration</h2>
            <pre class="inspector-code" data-testid="dialog-declaration">{{ declarationText }}</pre>
          </div>

          <div class="inspector-metrics">
            <div class="inspector-metric">
              <span class="inspector-metric__label">Validation</span>
              <span
                class="inspector-metric__value"
                :data-valid="validation.valid"
                data-testid="dialog-validation-status"
              >
                {{ validation.valid ? 'Valid' : 'Invalid' }}
              </span>
            </div>
            <div class="inspector-metric">
              <span class="inspector-metric__label">Errors / Warnings</span>
              <span class="inspector-metric__value" data-testid="dialog-issue-counts">
                {{ validation.errors.length }} / {{ validation.warnings.length }}
              </span>
            </div>
            <div class="inspector-metric">
              <span class="inspector-metric__label">Committed Edits</span>
              <span class="inspector-metric__value" data-testid="dialog-commit-count">
                {{ commitCount }}
              </span>
            </div>
          </div>

          <div v-if="validation.issues.length > 0" class="inspector-section">
            <h2 class="inspector-heading">Validation Issues</h2>
            <ul class="inspector-issues">
              <li v-for="(issue, index) in validation.issues" :key="`${issue.code}-${index}`">
                [{{ issue.severity }}] {{ issue.code }} ({{ issue.path }}): {{ issue.message }}
              </li>
            </ul>
          </div>
        </UiDialog>
      </header>

      <section class="preview-card" aria-label="Gradient プレビュー">
        <div class="preview-stage checkerboard-bg">
          <div
            class="preview-stage__fill"
            :style="previewBoxStyle"
            data-testid="gradient-preview"
          />
        </div>

        <div class="preview-meta">
          <span class="preview-badge" data-testid="gradient-fn">{{ functionName }}()</span>
          <span class="preview-commits" data-testid="commit-count">
            Commits: {{ commitCount }}
          </span>
        </div>

        <code class="code-preview" data-testid="gradient-css">
          {{ serializedCss ?? 'Invalid gradient' }}
        </code>

        <p v-if="lastOperationError" class="operation-error" role="alert">
          {{ lastOperationError.code }}: {{ lastOperationError.message }}
        </p>
      </section>

      <section class="controls-grid" aria-label="UI基盤コントロール">
        <div class="control-card">
          <h2 class="section-title">Gradient 設定</h2>

          <div class="field-row">
            <label for="gradient-kind-select" class="field-label">種別</label>
            <UiSelect
              id="gradient-kind-select"
              :model-value="gradient.kind"
              :options="kindOptions"
              aria-label="Gradient 種別"
              @update:model-value="handleKindChange"
            />
          </div>

          <div class="field-row">
            <UiSwitch
              id="gradient-repeating-switch"
              :model-value="gradient.repeating"
              label="Repeating を有効にする"
              @update:model-value="setRepeating"
            />
          </div>

          <div class="field-row">
            <div class="field-label-row">
              <label for="gradient-angle-input" class="field-label">角度</label>
              <span class="field-hint">
                {{ isAngleSupported ? `${Math.round(activeAngleValue)}deg` : 'radial では未使用' }}
              </span>
            </div>
            <div class="angle-control">
              <UiSlider
                :model-value="Math.round(activeAngleValue)"
                :min="0"
                :max="359"
                :step="1"
                :disabled="!isAngleSupported"
                aria-label="グラデーション角度スライダー"
                :aria-valuetext="`${Math.round(activeAngleValue)}度`"
                @update:model-value="handleAngleSliderUpdate"
                @commit="handleAngleSliderCommit"
                @cancel="handleAngleSliderCancel"
              />
              <UiNumberField
                id="gradient-angle-input"
                :model-value="activeAngleValue"
                :min="0"
                :max="359"
                :step="1"
                suffix="deg"
                :disabled="!isAngleSupported"
                aria-label="グラデーション角度"
                @update:model-value="handleAngleNumberUpdate"
              />
            </div>
          </div>
        </div>

        <div class="control-card">
          <h2 class="section-title">Color Stops (固定2点 PoC)</h2>

          <div class="stops-list">
            <div
              v-for="(stop, index) in colorStops"
              :key="stop.id"
              class="stop-row"
              :data-testid="`stop-row-${stop.id}`"
            >
              <div class="stop-row__top">
                <span class="stop-row__name">{{ getStopLabel(stop, index) }}</span>
                <span class="stop-row__pos">{{ Math.round(getStopPositionPercent(stop)) }}%</span>
              </div>

              <div class="stop-row__controls">
                <UiColorPicker
                  :model-value="stop.color"
                  :label="getStopLabel(stop, index)"
                  :session-key="stop.id"
                  @update:model-value="
                    (nextColor, meta) => handleStopColorUpdate(stop.id, nextColor, meta)
                  "
                  @commit="(nextColor, meta) => handleStopColorCommit(stop.id, nextColor, meta)"
                  @cancel="(meta) => handleStopColorCancel(stop.id, meta)"
                />

                <div class="stop-row__slider">
                  <UiSlider
                    :model-value="getStopPositionPercent(stop)"
                    :min="0"
                    :max="100"
                    :step="1"
                    :aria-label="`${getStopLabel(stop, index)} の位置`"
                    :aria-valuetext="`${Math.round(getStopPositionPercent(stop))}%`"
                    @update:model-value="
                      (nextPercent, gestureId) =>
                        handleStopPositionUpdate(stop.id, nextPercent, gestureId)
                    "
                    @commit="
                      (value, gestureId) => handleStopPositionCommit(stop.id, value, gestureId)
                    "
                    @cancel="(gestureId) => handleStopPositionCancel(stop.id, gestureId)"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <details class="disabled-check" data-testid="disabled-check-section">
        <summary class="disabled-check__summary">
          Disabled 状態の検証（2D カラーエリア / Picker）
        </summary>
        <div class="disabled-check__content">
          <UiColorArea2d
            :hue="200"
            :saturation="70"
            :value="80"
            disabled
            aria-label="無効な2Dカラーエリア"
          />
          <UiColorPicker :model-value="srgb(56, 189, 248, 1)" label="無効なColorPicker" disabled />
        </div>
      </details>

      <footer class="app-footer">
        <p class="package-versions" data-testid="package-versions">
          {{ coreInfo.name }}@{{ coreInfo.version }} / {{ cssInfo.name }}@{{ cssInfo.version }}
        </p>
      </footer>
    </main>
  </ConfigProvider>
</template>

<style scoped>
.app-shell {
  max-width: 60rem;
  margin: 0 auto;
  padding: var(--space-xl) var(--space-lg) var(--space-2xl);
  display: flex;
  flex-direction: column;
  gap: var(--space-xl);
}

.app-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-md);
}

.app-title {
  margin: 0;
  font-size: var(--text-2xl);
  line-height: 1.2;
}

.app-subtitle {
  margin: var(--space-2xs) 0 0;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

.preview-card,
.control-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
  padding: var(--space-lg);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background-color: var(--color-surface);
  box-shadow: var(--shadow-sm);
}

.preview-stage {
  position: relative;
  width: 100%;
  height: 10rem;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border-strong);
  overflow: hidden;
}

.preview-stage__fill {
  position: absolute;
  inset: 0;
}

.preview-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
}

.preview-badge {
  display: inline-flex;
  align-items: center;
  padding: var(--space-2xs) var(--space-sm);
  border-radius: var(--radius-full);
  background-color: var(--color-accent-subtle);
  color: var(--color-accent);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  font-weight: 600;
}

.preview-commits {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.code-preview {
  display: block;
  padding: var(--space-md);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-bg);
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  overflow-x: auto;
  word-break: break-all;
}

.operation-error {
  margin: 0;
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-md);
  background-color: var(--color-danger-subtle);
  color: var(--color-danger);
  font-size: var(--text-sm);
}

.controls-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-lg);
}

.section-title {
  margin: 0;
  font-size: var(--text-base);
  font-weight: 600;
}

.field-row {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}

.field-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
}

.field-label {
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--color-text-subtle);
}

.field-hint {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.angle-control {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 9.5rem;
  align-items: center;
  gap: var(--space-sm);
}

.stops-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.stop-row {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-md);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-subtle);
}

.stop-row__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
}

.stop-row__name {
  font-size: var(--text-sm);
  font-weight: 600;
}

.stop-row__pos {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.stop-row__controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-sm);
}

.stop-row__slider {
  flex: 1 1 8rem;
  min-width: 0;
}

.inspector-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}

.inspector-heading {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-muted);
}

.inspector-code {
  margin: 0;
  padding: var(--space-md);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-bg);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  white-space: pre-wrap;
  word-break: break-all;
}

.inspector-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-sm);
}

.inspector-metric {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  padding: var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-subtle);
}

.inspector-metric__label {
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.inspector-metric__value {
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  font-weight: 600;
}

.inspector-metric__value[data-valid='true'] {
  color: var(--color-success);
}

.inspector-metric__value[data-valid='false'] {
  color: var(--color-danger);
}

.inspector-issues {
  margin: 0;
  padding-left: var(--space-lg);
  font-size: var(--text-xs);
  color: var(--color-warning);
}

.disabled-check {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background-color: var(--color-surface);
  padding: var(--space-md) var(--space-lg);
}

.disabled-check__summary {
  cursor: pointer;
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--color-text-muted);
}

.disabled-check__content {
  display: grid;
  grid-template-columns: minmax(0, 18rem) auto;
  align-items: start;
  gap: var(--space-md);
  margin-top: var(--space-md);
}

@media (max-width: 720px) {
  .disabled-check__content {
    grid-template-columns: minmax(0, 1fr);
  }
}

.app-footer {
  border-top: 1px solid var(--color-border);
  padding-top: var(--space-md);
}

.package-versions {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

@media (max-width: 720px) {
  .app-shell {
    padding: var(--space-lg) var(--space-md) var(--space-xl);
  }

  .controls-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .angle-control {
    grid-template-columns: minmax(0, 1fr);
  }

  .inspector-metrics {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
