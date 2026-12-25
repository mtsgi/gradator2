<script setup lang="ts">
import { CircleAlert, Download, RefreshCw, RotateCcw, ShieldAlert, Trash2, X } from '@lucide/vue';
import type { PresetStorageReadResult } from '../../lib/preset-repository.ts';

interface StorageStatusBannerProps {
  storageState: PresetStorageReadResult;
  lastWriteError: {
    readonly code: string;
    readonly message: string;
    readonly retryable: boolean;
  } | null;
  externalSyncMessage: string | null;
  hasUserPresets: boolean;
}

defineProps<StorageStatusBannerProps>();

const emit = defineEmits<{
  'request:restore-backup': [];
  'request:reset-storage': [];
  'download:raw': [target: 'primary' | 'backup'];
  'export:draft': [];
  'export:all': [];
  'refresh:storage': [];
  'dismiss:write-error': [];
  'dismiss:external-sync': [];
}>();
</script>

<template>
  <div class="storage-banners">
    <!-- Future version read-only protection -->
    <div
      v-if="storageState.status === 'future-version'"
      class="storage-banner storage-banner--warning"
      role="alert"
      data-testid="storage-future-version-banner"
    >
      <p class="storage-banner__title">
        <ShieldAlert :size="15" class="ui-icon" aria-hidden="true" />
        <span> 未対応の将来バージョン（v{{ storageState.detectedVersion }}）を検出 </span>
      </p>
      <p class="storage-banner__body">
        {{
          storageState.futureSource === 'primary' ? '保存データ（主キー）' : 'バックアップデータ'
        }}が新しいスキーマ形式のため、データ保護のため保存を停止しています。自動上書き・ダウングレードは行われません。
      </p>
      <div class="storage-banner__actions">
        <button
          v-if="storageState.rawPrimary !== null"
          type="button"
          class="ui-button ui-button--compact"
          data-testid="storage-download-raw-primary"
          @click="emit('download:raw', 'primary')"
        >
          <Download :size="14" class="ui-icon" aria-hidden="true" />
          <span>主データを保存</span>
        </button>
        <button
          v-if="storageState.rawBackup !== null"
          type="button"
          class="ui-button ui-button--compact"
          data-testid="storage-download-raw-backup"
          @click="emit('download:raw', 'backup')"
        >
          <Download :size="14" class="ui-icon" aria-hidden="true" />
          <span>バックアップを保存</span>
        </button>
      </div>
    </div>

    <!-- Primary missing with valid backup -->
    <div
      v-else-if="storageState.status === 'primary-missing-with-backup'"
      class="storage-banner storage-banner--warning"
      role="alert"
      data-testid="storage-primary-missing-banner"
    >
      <p class="storage-banner__title">
        <ShieldAlert :size="15" class="ui-icon" aria-hidden="true" />
        <span>主データが見つかりません（バックアップあり）</span>
      </p>
      <p class="storage-banner__body">
        直前のバックアップ（{{ storageState.recoverableBackup.presets.length }}
        件）が見つかりました。誤って上書きしないよう自動保存を停止しています。
      </p>
      <div class="storage-banner__actions">
        <button
          type="button"
          class="ui-button ui-button--compact ui-button--primary"
          data-testid="storage-restore-backup-btn"
          @click="emit('request:restore-backup')"
        >
          <RotateCcw :size="14" class="ui-icon" aria-hidden="true" />
          <span>バックアップから復元</span>
        </button>
        <button
          type="button"
          class="ui-button ui-button--compact"
          data-testid="storage-download-raw-backup"
          @click="emit('download:raw', 'backup')"
        >
          <Download :size="14" class="ui-icon" aria-hidden="true" />
          <span>バックアップ原文</span>
        </button>
        <button
          type="button"
          class="ui-button ui-button--compact ui-button--danger"
          data-testid="storage-reset-btn"
          @click="emit('request:reset-storage')"
        >
          <Trash2 :size="14" class="ui-icon" aria-hidden="true" />
          <span>空で初期化</span>
        </button>
      </div>
    </div>

    <!-- Corrupted primary or backup -->
    <div
      v-else-if="storageState.status === 'corrupted'"
      class="storage-banner storage-banner--danger"
      role="alert"
      data-testid="storage-corrupted-banner"
    >
      <p class="storage-banner__title">
        <CircleAlert :size="15" class="ui-icon" aria-hidden="true" />
        <span>保存データの破損を検出しました</span>
      </p>
      <p class="storage-banner__body">
        {{
          storageState.issues[0]?.message ??
          'localStorage の保存データが破損しています。自動初期化は行わず保護しています。'
        }}
      </p>
      <div class="storage-banner__actions">
        <button
          v-if="storageState.recoverableBackup !== null"
          type="button"
          class="ui-button ui-button--compact ui-button--primary"
          data-testid="storage-restore-backup-btn"
          @click="emit('request:restore-backup')"
        >
          <RotateCcw :size="14" class="ui-icon" aria-hidden="true" />
          <span>バックアップから復元（{{ storageState.recoverableBackup.presets.length }}件）</span>
        </button>
        <button
          v-if="storageState.rawPrimary !== null"
          type="button"
          class="ui-button ui-button--compact"
          data-testid="storage-download-raw-primary"
          @click="emit('download:raw', 'primary')"
        >
          <Download :size="14" class="ui-icon" aria-hidden="true" />
          <span>破損データをダウンロード</span>
        </button>
        <button
          v-else-if="storageState.rawBackup !== null"
          type="button"
          class="ui-button ui-button--compact"
          data-testid="storage-download-raw-backup"
          @click="emit('download:raw', 'backup')"
        >
          <Download :size="14" class="ui-icon" aria-hidden="true" />
          <span>破損バックアップをダウンロード</span>
        </button>
        <button
          type="button"
          class="ui-button ui-button--compact ui-button--danger"
          data-testid="storage-reset-btn"
          @click="emit('request:reset-storage')"
        >
          <Trash2 :size="14" class="ui-icon" aria-hidden="true" />
          <span>空で初期化</span>
        </button>
      </div>
    </div>

    <!-- Storage unavailable -->
    <div
      v-else-if="storageState.status === 'unavailable'"
      class="storage-banner storage-banner--danger"
      role="alert"
      data-testid="storage-unavailable-banner"
    >
      <p class="storage-banner__title">
        <CircleAlert :size="15" class="ui-icon" aria-hidden="true" />
        <span>localStorage が利用できません</span>
      </p>
      <p class="storage-banner__body">{{ storageState.message }}</p>
      <div class="storage-banner__actions">
        <button
          type="button"
          class="ui-button ui-button--compact"
          data-testid="storage-retry-read-btn"
          @click="emit('refresh:storage')"
        >
          <RefreshCw :size="14" class="ui-icon" aria-hidden="true" />
          <span>再確認</span>
        </button>
        <button
          type="button"
          class="ui-button ui-button--compact"
          data-testid="storage-export-draft-btn"
          @click="emit('export:draft')"
        >
          <Download :size="14" class="ui-icon" aria-hidden="true" />
          <span>編集中のモデルを JSON 出力</span>
        </button>
      </div>
    </div>

    <!-- Write error banner (quota exceeded / access denied / conflict) -->
    <div
      v-if="lastWriteError !== null"
      class="storage-banner storage-banner--danger"
      role="alert"
      data-testid="storage-write-error-banner"
    >
      <div class="storage-banner__head-row">
        <p class="storage-banner__title">
          <CircleAlert :size="15" class="ui-icon" aria-hidden="true" />
          <span>保存エラー ({{ lastWriteError.code }})</span>
        </p>
        <button
          type="button"
          class="storage-banner__close"
          aria-label="エラー表示を閉じる"
          @click="emit('dismiss:write-error')"
        >
          <X :size="14" class="ui-icon" aria-hidden="true" />
        </button>
      </div>
      <p class="storage-banner__body">{{ lastWriteError.message }}</p>
      <div class="storage-banner__actions">
        <button
          type="button"
          class="ui-button ui-button--compact"
          data-testid="storage-write-error-refresh"
          @click="emit('refresh:storage')"
        >
          <RefreshCw :size="14" class="ui-icon" aria-hidden="true" />
          <span>最新状態を再読込</span>
        </button>
        <button
          v-if="hasUserPresets"
          type="button"
          class="ui-button ui-button--compact"
          data-testid="storage-write-error-export-all"
          @click="emit('export:all')"
        >
          <Download :size="14" class="ui-icon" aria-hidden="true" />
          <span>既存全件を JSON 退避</span>
        </button>
        <button
          type="button"
          class="ui-button ui-button--compact"
          data-testid="storage-write-error-export-draft"
          @click="emit('export:draft')"
        >
          <Download :size="14" class="ui-icon" aria-hidden="true" />
          <span>編集中を JSON 出力</span>
        </button>
      </div>
    </div>

    <!-- Cross-tab external sync info -->
    <div
      v-if="externalSyncMessage"
      class="storage-banner storage-banner--info"
      role="status"
      data-testid="storage-external-sync-banner"
    >
      <div class="storage-banner__head-row">
        <p class="storage-banner__body">{{ externalSyncMessage }}</p>
        <button
          type="button"
          class="storage-banner__close"
          aria-label="通知を閉じる"
          @click="emit('dismiss:external-sync')"
        >
          <X :size="14" class="ui-icon" aria-hidden="true" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.storage-banners {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}

.storage-banner {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  line-height: 1.45;
}

.storage-banner--warning {
  background-color: var(--color-warning-subtle);
  border: 1px solid rgb(251 191 36 / 0.35);
  color: var(--color-warning);
}

.storage-banner--danger {
  background-color: var(--color-danger-subtle);
  border: 1px solid rgb(248 113 113 / 0.35);
  color: var(--color-danger);
}

.storage-banner--info {
  background-color: var(--color-accent-subtle);
  border: 1px solid rgb(129 140 248 / 0.35);
  color: var(--color-accent-hover);
}

.storage-banner__head-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-xs);
}

.storage-banner__title {
  display: flex;
  align-items: center;
  gap: var(--space-2xs);
  margin: 0;
  font-weight: 700;
}

.storage-banner__body {
  margin: 0;
  color: var(--color-text);
  overflow-wrap: anywhere;
}

.storage-banner__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2xs);
}

.storage-banner__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  border: 0;
  border-radius: var(--radius-xs);
  background: transparent;
  color: inherit;
  cursor: pointer;
  flex-shrink: 0;
}

.storage-banner__close:hover {
  background-color: rgb(255 255 255 / 0.1);
}
</style>
