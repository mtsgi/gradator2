<script setup lang="ts">
import type { GradientValidationWarning } from '@gradator/core';
import {
  ArrowDownUp,
  Bookmark,
  CopyPlus,
  Download,
  FileCode2,
  FolderUp,
  Lock,
  Pencil,
  Save,
  SaveAll,
  Search,
  Star,
  Trash2,
  TriangleAlert,
  X,
} from '@lucide/vue';
import type {
  ActivePresetLink,
  PresetCatalogTab,
  PresetKindFilter,
  PresetSortOrder,
} from '../../composables/usePresetState.ts';
import type { PresetStorageReadResult } from '../../lib/preset-repository.ts';
import type { BuiltinPreset, UserPreset } from '../../lib/preset-schema.ts';
import PresetThumbnail from './PresetThumbnail.vue';
import StorageStatusBanner from './StorageStatusBanner.vue';

interface PresetPanelProps {
  catalogTab: PresetCatalogTab;
  searchQuery: string;
  kindFilter: PresetKindFilter;
  favoritesOnly: boolean;
  sortOrder: PresetSortOrder;
  builtinPresets: readonly BuiltinPreset[];
  filteredBuiltinPresets: readonly BuiltinPreset[];
  userPresetsCount: number;
  filteredUserPresets: readonly UserPreset[];
  warningsByPresetId: Readonly<Record<string, readonly GradientValidationWarning[]>>;
  activePresetLink: ActivePresetLink;
  hasUnsavedChanges: boolean;
  canOverwriteActive: boolean;
  isActiveSourceDeleted: boolean;
  activeExternalModification: UserPreset | null;
  canPersist: boolean;
  storageState: PresetStorageReadResult;
  lastWriteError: {
    readonly code: string;
    readonly message: string;
    readonly retryable: boolean;
  } | null;
  externalSyncMessage: string | null;
  statusToast: string | null;
}

defineProps<PresetPanelProps>();

const emit = defineEmits<{
  'update:catalogTab': [tab: PresetCatalogTab];
  'update:searchQuery': [query: string];
  'update:kindFilter': [kind: PresetKindFilter];
  'update:favoritesOnly': [favOnly: boolean];
  'update:sortOrder': [order: PresetSortOrder];
  'save:new': [];
  'save:overwrite': [];
  'save:as': [];
  'open:css-import': [];
  'open:json-import': [];
  'export:all': [];
  'export:single': [presetId: string];
  'load:builtin': [preset: BuiltinPreset];
  'load:user': [preset: UserPreset];
  'toggle:favorite': [presetId: string];
  'duplicate:user': [presetId: string];
  'rename:user': [preset: UserPreset];
  'delete:user': [preset: UserPreset];
  'request:restore-backup': [];
  'request:reset-storage': [];
  'download:raw': [target: 'primary' | 'backup'];
  'export:draft': [];
  'refresh:storage': [];
  'dismiss:write-error': [];
  'dismiss:external-sync': [];
  'dismiss:toast': [];
}>();

const KIND_FILTER_OPTIONS: readonly { readonly value: PresetKindFilter; readonly label: string }[] =
  [
    { value: 'all', label: 'すべて' },
    { value: 'linear', label: 'Linear' },
    { value: 'radial', label: 'Radial' },
    { value: 'conic', label: 'Conic' },
  ];

function formatKindBadge(kind: 'linear' | 'radial' | 'conic', repeating: boolean): string {
  const base = kind === 'linear' ? 'Linear' : kind === 'radial' ? 'Radial' : 'Conic';
  return repeating ? `Repeating ${base}` : base;
}

function formatUpdatedAt(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) {
    return iso;
  }
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
</script>

<template>
  <section class="preset-panel" aria-label="プリセット管理" data-testid="preset-panel">
    <div class="preset-panel__header">
      <h2 class="preset-panel__title">
        <Bookmark :size="15" class="ui-icon" aria-hidden="true" />
        <span>Presets</span>
      </h2>
      <span
        v-if="hasUnsavedChanges"
        class="preset-panel__dirty-badge"
        data-testid="preset-dirty-badge"
      >
        変更あり
      </span>
    </div>

    <!-- Active source status & save buttons -->
    <div class="preset-panel__active-card" data-testid="preset-active-status">
      <div class="preset-panel__active-meta">
        <span class="preset-panel__active-label">
          {{
            activePresetLink.source === 'user'
              ? 'ユーザープリセット'
              : activePresetLink.source === 'builtin'
                ? '内蔵プリセット（読取専用）'
                : '未保存のグラデーション'
          }}
        </span>
        <strong class="preset-panel__active-name" data-testid="preset-active-name">
          {{ activePresetLink.source === 'none' ? '新規 / 未保存' : activePresetLink.name }}
        </strong>
      </div>

      <p
        v-if="isActiveSourceDeleted"
        class="preset-panel__source-note preset-panel__source-note--warn"
        data-testid="preset-source-deleted-notice"
      >
        元のプリセットは削除されました。現在のキャンバス内容は維持されています（別名保存で再保存できます）。
      </p>
      <p
        v-else-if="activeExternalModification !== null"
        class="preset-panel__source-note preset-panel__source-note--warn"
        data-testid="preset-source-external-modified-notice"
      >
        保存元プリセットが外部で更新されています。上書き保存時に再確認します。
      </p>

      <div class="preset-panel__save-actions">
        <button
          v-if="activePresetLink.source === 'user'"
          type="button"
          class="ui-button ui-button--compact"
          :class="{ 'ui-button--primary': hasUnsavedChanges && canOverwriteActive }"
          :disabled="!canOverwriteActive"
          data-testid="preset-overwrite-btn"
          @click="emit('save:overwrite')"
        >
          <Save :size="14" class="ui-icon" aria-hidden="true" />
          <span>上書き保存</span>
        </button>

        <button
          v-if="activePresetLink.source === 'user' || activePresetLink.source === 'builtin'"
          type="button"
          class="ui-button ui-button--compact"
          :class="{ 'ui-button--primary': activePresetLink.source === 'builtin' }"
          :disabled="!canPersist"
          data-testid="preset-save-as-btn"
          @click="emit('save:as')"
        >
          <SaveAll :size="14" class="ui-icon" aria-hidden="true" />
          <span>別名保存</span>
        </button>

        <button
          v-else
          type="button"
          class="ui-button ui-button--compact ui-button--primary"
          :disabled="!canPersist"
          data-testid="preset-save-new-btn"
          @click="emit('save:new')"
        >
          <Save :size="14" class="ui-icon" aria-hidden="true" />
          <span>新規保存</span>
        </button>
      </div>
    </div>

    <!-- Import / Export tools -->
    <div class="preset-panel__tools" role="group" aria-label="インポートとエクスポート">
      <button
        type="button"
        class="ui-button ui-button--compact ui-button--accent preset-panel__tool-btn"
        data-testid="preset-open-css-import"
        @click="emit('open:css-import')"
      >
        <FileCode2 :size="13" class="ui-icon" aria-hidden="true" />
        <span>CSS 読込</span>
      </button>
      <button
        type="button"
        class="ui-button ui-button--compact preset-panel__tool-btn"
        :disabled="!canPersist"
        data-testid="preset-open-json-import"
        @click="emit('open:json-import')"
      >
        <FolderUp :size="13" class="ui-icon" aria-hidden="true" />
        <span>JSON 読込</span>
      </button>
      <button
        type="button"
        class="ui-button ui-button--compact preset-panel__tool-btn"
        :disabled="userPresetsCount === 0"
        data-testid="preset-export-all-btn"
        @click="emit('export:all')"
      >
        <Download :size="13" class="ui-icon" aria-hidden="true" />
        <span>全件書出</span>
      </button>
    </div>

    <StorageStatusBanner
      :storage-state="storageState"
      :last-write-error="lastWriteError"
      :external-sync-message="externalSyncMessage"
      :has-user-presets="userPresetsCount > 0"
      @request:restore-backup="emit('request:restore-backup')"
      @request:reset-storage="emit('request:reset-storage')"
      @download:raw="emit('download:raw', $event)"
      @export:draft="emit('export:draft')"
      @export:all="emit('export:all')"
      @refresh:storage="emit('refresh:storage')"
      @dismiss:write-error="emit('dismiss:write-error')"
      @dismiss:external-sync="emit('dismiss:external-sync')"
    />

    <div
      v-if="statusToast"
      class="preset-panel__toast"
      role="status"
      aria-live="polite"
      data-testid="preset-status-toast"
    >
      <span>{{ statusToast }}</span>
      <button
        type="button"
        class="preset-panel__toast-close"
        aria-label="通知を閉じる"
        @click="emit('dismiss:toast')"
      >
        <X :size="13" class="ui-icon" aria-hidden="true" />
      </button>
    </div>

    <!-- Built-in / My Presets switch -->
    <div class="preset-panel__tabs" role="tablist" aria-label="プリセット種別切替">
      <button
        type="button"
        role="tab"
        class="preset-panel__tab-btn"
        :aria-selected="catalogTab === 'builtin'"
        data-testid="preset-catalog-tab-builtin"
        @click="emit('update:catalogTab', 'builtin')"
      >
        内蔵 ({{ builtinPresets.length }})
      </button>
      <button
        type="button"
        role="tab"
        class="preset-panel__tab-btn"
        :aria-selected="catalogTab === 'user'"
        data-testid="preset-catalog-tab-user"
        @click="emit('update:catalogTab', 'user')"
      >
        My Presets ({{ userPresetsCount }})
      </button>
    </div>

    <!-- Search & Filters -->
    <div class="preset-panel__filters">
      <div class="preset-panel__search">
        <Search :size="14" class="ui-icon preset-panel__search-icon" aria-hidden="true" />
        <input
          :value="searchQuery"
          type="search"
          class="preset-panel__search-input"
          placeholder="名前で検索..."
          aria-label="プリセット名で検索"
          data-testid="preset-search-input"
          @input="emit('update:searchQuery', ($event.target as HTMLInputElement).value)"
        />
        <button
          v-if="searchQuery.length > 0"
          type="button"
          class="preset-panel__search-clear"
          aria-label="検索をクリア"
          data-testid="preset-search-clear"
          @click="emit('update:searchQuery', '')"
        >
          <X :size="13" class="ui-icon" aria-hidden="true" />
        </button>
      </div>

      <div class="preset-panel__kind-filter" role="group" aria-label="Gradient 種別フィルター">
        <button
          v-for="opt in KIND_FILTER_OPTIONS"
          :key="opt.value"
          type="button"
          class="preset-panel__kind-btn"
          :aria-pressed="kindFilter === opt.value"
          :data-testid="`preset-kind-filter-${opt.value}`"
          @click="emit('update:kindFilter', opt.value)"
        >
          {{ opt.label }}
        </button>
      </div>

      <div v-if="catalogTab === 'user'" class="preset-panel__user-controls">
        <button
          type="button"
          class="preset-panel__filter-pill"
          :aria-pressed="favoritesOnly"
          data-testid="preset-favorites-filter"
          @click="emit('update:favoritesOnly', !favoritesOnly)"
        >
          <Star :size="13" class="ui-icon" aria-hidden="true" />
          <span>お気に入りのみ</span>
        </button>

        <button
          type="button"
          class="preset-panel__filter-pill"
          data-testid="preset-sort-toggle"
          @click="
            emit('update:sortOrder', sortOrder === 'updated-desc' ? 'updated-asc' : 'updated-desc')
          "
        >
          <ArrowDownUp :size="13" class="ui-icon" aria-hidden="true" />
          <span>{{ sortOrder === 'updated-desc' ? '更新が新しい順' : '更新が古い順' }}</span>
        </button>
      </div>
    </div>

    <!-- Built-in Catalog List -->
    <ul
      v-if="catalogTab === 'builtin'"
      class="preset-panel__list"
      data-testid="preset-builtin-list"
    >
      <li
        v-for="preset in filteredBuiltinPresets"
        :key="preset.id"
        class="preset-card"
        :class="{
          'preset-card--active':
            activePresetLink.source === 'builtin' && activePresetLink.id === preset.id,
        }"
        :data-testid="`preset-card-${preset.id}`"
      >
        <button
          type="button"
          class="preset-card__load-btn"
          :data-testid="`preset-load-${preset.id}`"
          @click="emit('load:builtin', preset)"
        >
          <PresetThumbnail :gradient="preset.gradient" size="md" />
          <div class="preset-card__body">
            <div class="preset-card__title-row">
              <span class="preset-card__name">{{ preset.name }}</span>
              <span class="preset-card__readonly-pill" title="読み取り専用">
                <Lock :size="11" class="ui-icon" aria-hidden="true" />
              </span>
            </div>
            <div class="preset-card__meta">
              <span class="preset-card__kind-tag">
                {{ formatKindBadge(preset.gradient.kind, preset.gradient.repeating) }}
              </span>
            </div>
          </div>
        </button>
      </li>
      <li v-if="filteredBuiltinPresets.length === 0" class="preset-panel__empty">
        条件に一致する内蔵プリセットがありません。
      </li>
    </ul>

    <!-- User Presets List -->
    <ul v-else class="preset-panel__list" data-testid="preset-user-list">
      <li
        v-for="preset in filteredUserPresets"
        :key="preset.id"
        class="preset-card"
        :class="{
          'preset-card--active':
            activePresetLink.source === 'user' && activePresetLink.id === preset.id,
        }"
        :data-testid="`preset-card-${preset.id}`"
      >
        <button
          type="button"
          class="preset-card__load-btn"
          :data-testid="`preset-load-${preset.id}`"
          @click="emit('load:user', preset)"
        >
          <PresetThumbnail :gradient="preset.gradient" size="md" />
          <div class="preset-card__body">
            <div class="preset-card__title-row">
              <span class="preset-card__name" :data-testid="`preset-name-${preset.id}`">
                {{ preset.name }}
              </span>
              <span
                v-if="(warningsByPresetId[preset.id]?.length ?? 0) > 0"
                class="preset-card__warn-pill"
                :title="`Core 警告 ${warningsByPresetId[preset.id]?.length} 件`"
                :data-testid="`preset-warn-${preset.id}`"
              >
                <TriangleAlert :size="11" class="ui-icon" aria-hidden="true" />
              </span>
            </div>
            <div class="preset-card__meta">
              <span class="preset-card__kind-tag">
                {{ formatKindBadge(preset.gradient.kind, preset.gradient.repeating) }}
              </span>
              <span class="preset-card__date">{{ formatUpdatedAt(preset.updatedAt) }}</span>
            </div>
          </div>
        </button>

        <div class="preset-card__actions" role="group" :aria-label="`${preset.name} の操作`">
          <button
            type="button"
            class="preset-card__icon-btn"
            :class="{ 'preset-card__icon-btn--fav': preset.favorite }"
            :aria-pressed="preset.favorite"
            :aria-label="
              preset.favorite
                ? `${preset.name} をお気に入り解除`
                : `${preset.name} をお気に入り登録`
            "
            :disabled="!canPersist"
            :data-testid="`preset-favorite-${preset.id}`"
            @click="emit('toggle:favorite', preset.id)"
          >
            <Star :size="14" class="ui-icon" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="preset-card__icon-btn"
            :aria-label="`${preset.name} を複製`"
            :disabled="!canPersist"
            :data-testid="`preset-duplicate-${preset.id}`"
            @click="emit('duplicate:user', preset.id)"
          >
            <CopyPlus :size="14" class="ui-icon" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="preset-card__icon-btn"
            :aria-label="`${preset.name} の名前を変更`"
            :disabled="!canPersist"
            :data-testid="`preset-rename-${preset.id}`"
            @click="emit('rename:user', preset)"
          >
            <Pencil :size="14" class="ui-icon" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="preset-card__icon-btn"
            :aria-label="`${preset.name} を JSON エクスポート`"
            :data-testid="`preset-export-${preset.id}`"
            @click="emit('export:single', preset.id)"
          >
            <Download :size="14" class="ui-icon" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="preset-card__icon-btn preset-card__icon-btn--danger"
            :aria-label="`${preset.name} を削除`"
            :disabled="!canPersist"
            :data-testid="`preset-delete-${preset.id}`"
            @click="emit('delete:user', preset)"
          >
            <Trash2 :size="14" class="ui-icon" aria-hidden="true" />
          </button>
        </div>
      </li>

      <li
        v-if="filteredUserPresets.length === 0"
        class="preset-panel__empty"
        data-testid="preset-user-empty"
      >
        {{
          userPresetsCount === 0
            ? '保存済みのプリセットはまだありません。「新規保存」または「CSS 読込」で追加できます。'
            : '条件に一致するユーザープリセットがありません。'
        }}
      </li>
    </ul>
  </section>
</template>

<style scoped>
.preset-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  padding: var(--space-md);
  background-color: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  min-width: 0;
}

.preset-panel__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs);
}

.preset-panel__title {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--color-text-muted);
}

.preset-panel__dirty-badge {
  padding: 2px 7px;
  border-radius: var(--radius-full);
  background-color: var(--color-warning-subtle);
  border: 1px solid rgb(251 191 36 / 0.4);
  color: var(--color-warning);
  font-size: 0.68rem;
  font-weight: 700;
  white-space: nowrap;
}

.preset-panel__active-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-surface-subtle);
}

.preset-panel__active-meta {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.preset-panel__active-label {
  font-size: 0.68rem;
  color: var(--color-text-muted);
}

.preset-panel__active-name {
  font-size: var(--text-xs);
  color: var(--color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preset-panel__source-note {
  margin: 0;
  padding: var(--space-2xs) var(--space-xs);
  border-radius: var(--radius-xs);
  font-size: 0.7rem;
  line-height: 1.4;
}

.preset-panel__source-note--warn {
  background-color: var(--color-warning-subtle);
  color: var(--color-warning);
}

.preset-panel__save-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2xs);
}

.preset-panel__save-actions > .ui-button {
  flex: 1 1 auto;
}

.preset-panel__tools {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-2xs);
}

.preset-panel__tool-btn {
  gap: 3px;
  padding-inline: 4px;
  font-size: 0.68rem;
  min-width: 0;
}

.preset-panel__toast {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs);
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  background-color: var(--color-success-subtle);
  color: var(--color-success);
  font-size: var(--text-xs);
}

.preset-panel__toast-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  padding: 2px;
}

.preset-panel__tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
}

.preset-panel__tab-btn {
  min-height: 1.875rem;
  padding: 0 var(--space-xs);
  border: 0;
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.preset-panel__tab-btn[aria-selected='true'] {
  background-color: var(--color-control);
  color: var(--color-text);
}

.preset-panel__filters {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}

.preset-panel__search {
  position: relative;
  display: flex;
  align-items: center;
}

.preset-panel__search-icon {
  position: absolute;
  left: var(--space-xs);
  color: var(--color-text-muted);
}

.preset-panel__search-input {
  width: 100%;
  min-height: var(--size-control-sm);
  padding: var(--space-2xs) 1.75rem var(--space-2xs) 1.75rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
  color: var(--color-text);
  font-size: var(--text-xs);
}

.preset-panel__search-clear {
  position: absolute;
  right: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  border: 0;
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
}

.preset-panel__kind-filter {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
}

.preset-panel__kind-btn {
  min-height: 1.625rem;
  padding: 0 2px;
  border: 0;
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--color-text-muted);
  font-size: 0.7rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.preset-panel__kind-btn[aria-pressed='true'] {
  background-color: var(--color-control);
  color: var(--color-text);
}

.preset-panel__user-controls {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2xs);
}

.preset-panel__filter-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 1 1 auto;
  justify-content: center;
  min-height: 1.75rem;
  padding: 0 var(--space-xs);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
  color: var(--color-text-muted);
  font-size: 0.7rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.preset-panel__filter-pill[aria-pressed='true'] {
  background-color: var(--color-warning-subtle);
  border-color: rgb(251 191 36 / 0.4);
  color: var(--color-warning);
}

.preset-panel__list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  max-height: 34rem;
  overflow-y: auto;
}

.preset-card {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-surface-subtle);
  overflow: hidden;
  transition: border-color var(--duration-fast) var(--easing-standard);
}

.preset-card:hover {
  border-color: var(--color-border-strong);
}

.preset-card--active {
  border-color: var(--color-accent);
  box-shadow: 0 0 0 1px var(--color-accent-subtle);
}

.preset-card__load-btn {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  width: 100%;
  padding: var(--space-xs);
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.preset-card__body {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.preset-card__title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2xs);
}

.preset-card__name {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preset-card__readonly-pill {
  display: inline-flex;
  align-items: center;
  color: var(--color-text-muted);
  flex-shrink: 0;
}

.preset-card__warn-pill {
  display: inline-flex;
  align-items: center;
  color: var(--color-warning);
  flex-shrink: 0;
}

.preset-card__meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2xs);
  font-size: 0.68rem;
  color: var(--color-text-muted);
}

.preset-card__kind-tag {
  font-family: var(--font-mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preset-card__date {
  font-family: var(--font-mono);
  font-size: 0.65rem;
  white-space: nowrap;
}

.preset-card__actions {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  border-top: 1px solid var(--color-border);
  background-color: var(--color-bg);
}

.preset-card__icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 1.875rem;
  border: 0;
  border-right: 1px solid var(--color-border);
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--easing-standard),
    color var(--duration-fast) var(--easing-standard);
}

.preset-card__icon-btn:last-child {
  border-right: 0;
}

.preset-card__icon-btn:hover:not(:disabled) {
  background-color: var(--color-control);
  color: var(--color-text);
}

.preset-card__icon-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.preset-card__icon-btn--fav {
  color: var(--color-warning);
}

.preset-card__icon-btn--danger:hover:not(:disabled) {
  background-color: var(--color-danger-subtle);
  color: var(--color-danger);
}

.preset-panel__empty {
  padding: var(--space-md) var(--space-sm);
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-sm);
  text-align: center;
  font-size: var(--text-xs);
  color: var(--color-text-muted);
  line-height: 1.5;
}

@media (max-width: 1099px) {
  .preset-panel__list {
    max-height: none;
  }
}

@media (pointer: coarse) {
  .preset-panel__tab-btn,
  .preset-panel__kind-btn,
  .preset-panel__filter-pill,
  .preset-panel__search-input,
  .preset-card__icon-btn {
    min-height: var(--size-touch-target);
  }
}
</style>
