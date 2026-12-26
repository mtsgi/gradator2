<script setup lang="ts">
import type { GradientValidationWarning } from '@gradator/core';
import { CircleAlert, FileUp, TriangleAlert } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import type { StorageRawSnapshot } from '../../lib/preset-repository.ts';
import {
  MAX_PRESET_JSON_BYTES,
  parsePresetExportJson,
  type PresetSchemaIssue,
  type UserPreset,
} from '../../lib/preset-schema.ts';
import type { ImportConflictResolution, PresetImportPlan } from '../../lib/preset-transfer.ts';
import UiDialog from '../ui/UiDialog.vue';
import PresetThumbnail from './PresetThumbnail.vue';

interface PresetJsonImportDialogProps {
  open: boolean;
  canPersist: boolean;
  buildPlan: (
    presets: readonly UserPreset[],
    warningsByPresetId: Readonly<Record<string, readonly GradientValidationWarning[]>>,
  ) => {
    readonly plan: PresetImportPlan;
    readonly snapshot: StorageRawSnapshot;
  };
  commitImport: (options: {
    readonly plan: PresetImportPlan;
    readonly decisions: Readonly<Record<string, ImportConflictResolution | undefined>>;
    readonly expectedSnapshot: StorageRawSnapshot;
  }) => Promise<{
    readonly ok: boolean;
    readonly code?: string;
    readonly message?: string;
  }>;
}

const props = defineProps<PresetJsonImportDialogProps>();

const emit = defineEmits<{
  'update:open': [open: boolean];
  imported: [];
}>();

const rawJsonText = ref('');
const selectedFilename = ref<string | null>(null);
const parseIssues = ref<readonly PresetSchemaIssue[]>([]);
const futureVersion = ref<number | null>(null);
const parsedPresets = ref<readonly UserPreset[] | null>(null);
const parsedWarnings = ref<Readonly<Record<string, readonly GradientValidationWarning[]>>>({});
const currentPlan = ref<PresetImportPlan | null>(null);
const planSnapshot = ref<StorageRawSnapshot | null>(null);
const decisions = ref<Record<string, ImportConflictResolution | undefined>>({});
const staleReconfirmMessage = ref<string | null>(null);
const commitError = ref<string | null>(null);
const isSubmitting = ref(false);
const fileInputRef = ref<HTMLInputElement | null>(null);

function resetState(): void {
  rawJsonText.value = '';
  selectedFilename.value = null;
  parseIssues.value = [];
  futureVersion.value = null;
  parsedPresets.value = null;
  parsedWarnings.value = {};
  currentPlan.value = null;
  planSnapshot.value = null;
  decisions.value = {};
  staleReconfirmMessage.value = null;
  commitError.value = null;
  isSubmitting.value = false;
  if (fileInputRef.value) {
    fileInputRef.value.value = '';
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      resetState();
    }
  },
);

function parseAndPlan(text: string): void {
  parseIssues.value = [];
  futureVersion.value = null;
  parsedPresets.value = null;
  parsedWarnings.value = {};
  currentPlan.value = null;
  planSnapshot.value = null;
  decisions.value = {};
  staleReconfirmMessage.value = null;
  commitError.value = null;

  if (text.trim().length === 0) {
    return;
  }

  const result = parsePresetExportJson(text);
  if (result.status === 'future-version') {
    futureVersion.value = result.detectedVersion;
    parseIssues.value = result.issues;
    return;
  }
  if (result.status === 'invalid') {
    parseIssues.value = result.issues;
    return;
  }

  parsedPresets.value = result.document.presets;
  parsedWarnings.value = result.warningsByPresetId;

  const built = props.buildPlan(result.document.presets, result.warningsByPresetId);
  currentPlan.value = built.plan;
  planSnapshot.value = built.snapshot;
}

function handleTextInput(event: Event): void {
  const value = (event.target as HTMLTextAreaElement).value;
  rawJsonText.value = value;
  selectedFilename.value = null;
  parseAndPlan(value);
}

async function handleFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) {
    return;
  }
  selectedFilename.value = file.name;
  if (file.size > MAX_PRESET_JSON_BYTES) {
    rawJsonText.value = '';
    currentPlan.value = null;
    parseIssues.value = [
      {
        code: 'INPUT_SIZE_EXCEEDED',
        path: '',
        message: `ファイルサイズ（${file.size.toLocaleString()} bytes）が上限（2 MiB）を超えています。`,
      },
    ];
    return;
  }
  const text = await file.text();
  rawJsonText.value = text;
  parseAndPlan(text);
}

function setConflictDecision(presetId: string, resolution: ImportConflictResolution): void {
  decisions.value = {
    ...decisions.value,
    [presetId]: resolution,
  };
  commitError.value = null;
}

function setAllConflictDecisions(resolution: ImportConflictResolution): void {
  const plan = currentPlan.value;
  if (!plan) {
    return;
  }
  const next: Record<string, ImportConflictResolution | undefined> = { ...decisions.value };
  for (const item of plan.items) {
    if (item.classification === 'conflict') {
      next[item.preset.id] = resolution;
    }
  }
  decisions.value = next;
  commitError.value = null;
}

const unresolvedConflictCount = computed(() => {
  const plan = currentPlan.value;
  if (!plan) {
    return 0;
  }
  let count = 0;
  for (const item of plan.items) {
    if (item.classification === 'conflict' && !decisions.value[item.preset.id]) {
      count += 1;
    }
  }
  return count;
});

const canConfirmImport = computed(() => {
  const plan = currentPlan.value;
  if (!plan || !planSnapshot.value || !props.canPersist || isSubmitting.value) {
    return false;
  }
  if (plan.items.length === 0) {
    return false;
  }
  return unresolvedConflictCount.value === 0;
});

async function handleConfirmImport(): Promise<void> {
  if (!currentPlan.value || !planSnapshot.value || !canConfirmImport.value) {
    return;
  }
  isSubmitting.value = true;
  commitError.value = null;
  staleReconfirmMessage.value = null;

  try {
    const res = await props.commitImport({
      plan: currentPlan.value,
      decisions: decisions.value,
      expectedSnapshot: planSnapshot.value,
    });

    if (!res.ok) {
      if (res.code === 'STORAGE_CONFLICT' && parsedPresets.value !== null) {
        // Re-plan against the latest storage snapshot and require explicit re-confirmation
        const rebuilt = props.buildPlan(parsedPresets.value, parsedWarnings.value);
        currentPlan.value = rebuilt.plan;
        planSnapshot.value = rebuilt.snapshot;
        decisions.value = {};
        staleReconfirmMessage.value =
          res.message ??
          '確定直前に保存データが更新されたため、最新の競合状態を再確認してください。';
        return;
      }
      commitError.value = res.message ?? 'JSON インポートの保存に失敗しました。';
      return;
    }

    emit('imported');
    emit('update:open', false);
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <UiDialog
    :open="open"
    title="JSON プリセットのインポート"
    description="Gradator 2（format: gradator-presets, version: 1）の JSON ファイルまたはテキストを読み込みます。現在編集中のキャンバス内容は変更されません。"
    @update:open="emit('update:open', $event)"
  >
    <div class="json-import" data-testid="json-import-dialog">
      <div class="json-import__file-row">
        <label class="ui-button ui-button--compact json-import__file-label">
          <FileUp :size="15" class="ui-icon" aria-hidden="true" />
          <span>JSON ファイルを選択</span>
          <input
            ref="fileInputRef"
            type="file"
            accept=".json,application/json"
            class="sr-only"
            data-testid="json-import-file-input"
            @change="handleFileChange"
          />
        </label>
        <span
          v-if="selectedFilename"
          class="json-import__filename"
          data-testid="json-import-filename"
        >
          {{ selectedFilename }}
        </span>
      </div>

      <label class="json-import__textarea-wrap">
        <span class="json-import__label">または JSON テキストを貼り付け</span>
        <textarea
          :value="rawJsonText"
          rows="5"
          class="json-import__textarea"
          placeholder='{"format": "gradator-presets", "version": 1, "exportedAt": "...", "presets": [...]}'
          spellcheck="false"
          data-testid="json-import-textarea"
          @input="handleTextInput"
        />
      </label>

      <!-- Validation errors (entire file rejected) -->
      <div
        v-if="parseIssues.length > 0"
        class="json-import__errors"
        role="alert"
        data-testid="json-import-errors"
      >
        <p class="json-import__status-title">
          <CircleAlert :size="15" class="ui-icon" aria-hidden="true" />
          <span>
            {{
              futureVersion !== null
                ? `未対応バージョン（v${futureVersion}）のためファイル全体を拒否しました`
                : `検証エラー（${parseIssues.length} 件）によりファイル全体を拒否しました`
            }}
          </span>
        </p>
        <ul class="json-import__issue-list">
          <li v-for="(issue, index) in parseIssues.slice(0, 12)" :key="`${issue.code}-${index}`">
            <code>{{ issue.code }}</code>
            <span v-if="issue.path"> ({{ issue.path }})</span>: {{ issue.message }}
          </li>
          <li v-if="parseIssues.length > 12">ほか {{ parseIssues.length - 12 }} 件のエラー</li>
        </ul>
      </div>

      <!-- Stale conflict reconfirm notice -->
      <p
        v-if="staleReconfirmMessage"
        class="json-import__stale"
        role="status"
        data-testid="json-import-stale-notice"
      >
        {{ staleReconfirmMessage }}
      </p>

      <!-- Validated import plan -->
      <div v-if="currentPlan" class="json-import__plan" data-testid="json-import-plan">
        <div class="json-import__summary" data-testid="json-import-summary">
          <span class="json-import__chip">合計 {{ currentPlan.counts.total }} 件</span>
          <span class="json-import__chip json-import__chip--new">
            新規 {{ currentPlan.counts.newCount }}
          </span>
          <span class="json-import__chip json-import__chip--skip">
            完全一致スキップ {{ currentPlan.counts.identicalCount }}
          </span>
          <span
            v-if="currentPlan.counts.conflictCount > 0"
            class="json-import__chip json-import__chip--conflict"
          >
            ID 競合 {{ currentPlan.counts.conflictCount }}
          </span>
        </div>

        <div
          v-if="currentPlan.counts.conflictCount > 0"
          class="json-import__bulk-row"
          data-testid="json-import-bulk-actions"
        >
          <span class="json-import__bulk-label">競合を一括選択:</span>
          <button
            type="button"
            class="ui-button ui-button--compact"
            data-testid="json-import-bulk-add-new"
            @click="setAllConflictDecisions('add-new')"
          >
            すべて別 ID で追加
          </button>
          <button
            type="button"
            class="ui-button ui-button--compact"
            data-testid="json-import-bulk-overwrite"
            @click="setAllConflictDecisions('overwrite')"
          >
            すべて上書き
          </button>
          <button
            type="button"
            class="ui-button ui-button--compact"
            data-testid="json-import-bulk-skip"
            @click="setAllConflictDecisions('skip')"
          >
            すべてスキップ
          </button>
        </div>

        <p v-if="currentPlan.items.length === 0" class="json-import__empty">
          インポート対象のプリセットが 0 件です。
        </p>

        <ul v-else class="json-import__list" data-testid="json-import-item-list">
          <li
            v-for="item in currentPlan.items"
            :key="item.preset.id"
            class="json-import__item"
            :data-testid="`json-import-item-${item.preset.id}`"
          >
            <div class="json-import__item-main">
              <PresetThumbnail :gradient="item.preset.gradient" size="sm" />
              <div class="json-import__item-info">
                <div class="json-import__item-name-row">
                  <strong class="json-import__item-name">{{ item.preset.name }}</strong>
                  <span
                    class="json-import__badge"
                    :class="`json-import__badge--${item.classification}`"
                    :data-testid="`json-import-badge-${item.preset.id}`"
                  >
                    {{
                      item.classification === 'new'
                        ? '新規追加'
                        : item.classification === 'identical'
                          ? '完全一致 (スキップ)'
                          : 'ID 競合'
                    }}
                  </span>
                </div>
                <span class="json-import__item-id">ID: {{ item.preset.id }}</span>
                <span
                  v-if="item.warnings.length > 0"
                  class="json-import__item-warn"
                  :data-testid="`json-import-warn-${item.preset.id}`"
                >
                  <TriangleAlert :size="12" class="ui-icon" aria-hidden="true" />
                  Core 警告 {{ item.warnings.length }} 件（保持してインポート）
                </span>
              </div>
            </div>

            <div
              v-if="item.classification === 'conflict'"
              class="json-import__conflict-controls"
              role="group"
              :aria-label="`${item.preset.name} の競合解決方法`"
            >
              <button
                type="button"
                class="json-import__choice-btn"
                :aria-pressed="decisions[item.preset.id] === 'add-new'"
                :data-testid="`json-import-conflict-add-new-${item.preset.id}`"
                @click="setConflictDecision(item.preset.id, 'add-new')"
              >
                別 ID で追加
              </button>
              <button
                type="button"
                class="json-import__choice-btn"
                :aria-pressed="decisions[item.preset.id] === 'overwrite'"
                :data-testid="`json-import-conflict-overwrite-${item.preset.id}`"
                @click="setConflictDecision(item.preset.id, 'overwrite')"
              >
                既存を上書き
              </button>
              <button
                type="button"
                class="json-import__choice-btn"
                :aria-pressed="decisions[item.preset.id] === 'skip'"
                :data-testid="`json-import-conflict-skip-${item.preset.id}`"
                @click="setConflictDecision(item.preset.id, 'skip')"
              >
                スキップ
              </button>
            </div>
          </li>
        </ul>

        <p
          v-if="unresolvedConflictCount > 0"
          class="json-import__hint"
          data-testid="json-import-unresolved-hint"
        >
          未選択の ID 競合が
          {{ unresolvedConflictCount }} 件あります。各競合の処理方法を選択すると確定できます。
        </p>
      </div>

      <p
        v-if="commitError"
        class="json-import__errors"
        role="alert"
        data-testid="json-import-commit-error"
      >
        {{ commitError }}
      </p>
    </div>

    <template #footer>
      <button
        type="button"
        class="ui-button"
        data-testid="json-import-cancel"
        @click="emit('update:open', false)"
      >
        キャンセル
      </button>
      <button
        type="button"
        class="ui-button ui-button--primary"
        :disabled="!canConfirmImport"
        data-testid="json-import-confirm"
        @click="handleConfirmImport"
      >
        一括インポートを確定
      </button>
    </template>
  </UiDialog>
</template>

<style scoped>
.json-import {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.json-import__file-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-sm);
}

.json-import__file-label {
  position: relative;
}

.json-import__filename {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--color-text-subtle);
  overflow-wrap: anywhere;
}

.json-import__textarea-wrap {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
}

.json-import__label {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text-muted);
}

.json-import__textarea {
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

.json-import__errors {
  margin: 0;
  padding: var(--space-sm);
  border-radius: var(--radius-sm);
  background-color: var(--color-danger-subtle);
  border: 1px solid rgb(248 113 113 / 0.35);
  color: var(--color-danger);
  font-size: var(--text-xs);
}

.json-import__status-title {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  margin: 0 0 var(--space-2xs);
  font-weight: 700;
}

.json-import__issue-list {
  margin: 0;
  padding-left: var(--space-lg);
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: var(--color-text);
  overflow-wrap: anywhere;
}

.json-import__stale {
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  border: 1px solid rgb(251 191 36 / 0.4);
  background-color: var(--color-warning-subtle);
  color: var(--color-warning);
  font-size: var(--text-xs);
}

.json-import__plan {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.json-import__summary {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
}

.json-import__chip {
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  background-color: var(--color-surface-elevated);
  border: 1px solid var(--color-border);
  font-size: var(--text-xs);
  color: var(--color-text-subtle);
}

.json-import__chip--new {
  background-color: var(--color-success-subtle);
  color: var(--color-success);
  border-color: rgb(74 222 128 / 0.3);
}

.json-import__chip--skip {
  color: var(--color-text-muted);
}

.json-import__chip--conflict {
  background-color: var(--color-warning-subtle);
  color: var(--color-warning);
  border-color: rgb(251 191 36 / 0.35);
}

.json-import__bulk-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2xs);
}

.json-import__bulk-label {
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.json-import__list {
  margin: 0;
  padding: var(--space-xs);
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  max-height: 15rem;
  overflow-y: auto;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-subtle);
}

.json-import__item {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-xs);
  border-radius: var(--radius-sm);
  background-color: var(--color-surface);
  border: 1px solid var(--color-border);
}

.json-import__item-main {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  min-width: 0;
}

.json-import__item-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
}

.json-import__item-name-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-xs);
}

.json-import__item-name {
  font-size: var(--text-xs);
  color: var(--color-text);
  overflow-wrap: anywhere;
}

.json-import__item-id {
  font-family: var(--font-mono);
  font-size: 0.7rem;
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}

.json-import__item-warn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.7rem;
  color: var(--color-warning);
}

.json-import__badge {
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  font-size: 0.68rem;
  font-weight: 600;
}

.json-import__badge--new {
  background-color: var(--color-success-subtle);
  color: var(--color-success);
}

.json-import__badge--identical {
  background-color: var(--color-control);
  color: var(--color-text-muted);
}

.json-import__badge--conflict {
  background-color: var(--color-warning-subtle);
  color: var(--color-warning);
}

.json-import__conflict-controls {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2xs);
}

.json-import__choice-btn {
  min-height: 1.875rem;
  padding: 0 var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
}

.json-import__choice-btn[aria-pressed='true'] {
  background-color: var(--color-accent-subtle);
  border-color: var(--color-accent);
  color: var(--color-accent-hover);
}

.json-import__empty,
.json-import__hint {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

@media (pointer: coarse) {
  .json-import__choice-btn {
    min-height: var(--size-touch-target);
  }
}
</style>
