<script setup lang="ts">
import type { GradientKind } from '@gradator/core';
import { ChartPie, Check, CircleDot, Copy, MoveUpRight } from '@lucide/vue';

interface EditorToolbarProps {
  activeKind: GradientKind;
  canCopy: boolean;
  copyStatus: 'idle' | 'copied' | 'fallback';
}

defineProps<EditorToolbarProps>();

const emit = defineEmits<{
  copy: [];
}>();
</script>

<template>
  <div class="editor-toolbar">
    <div class="editor-toolbar__kinds" role="group" aria-label="グラデーション種別">
      <button
        type="button"
        class="editor-toolbar__kind-btn"
        :aria-pressed="activeKind === 'linear'"
        data-testid="kind-btn-linear"
      >
        <MoveUpRight :size="16" class="ui-icon" aria-hidden="true" />
        <span>Linear</span>
      </button>
      <button
        type="button"
        class="editor-toolbar__kind-btn editor-toolbar__kind-btn--upcoming"
        disabled
        aria-label="Radial（準備中）"
        title="Radial グラデーション編集は準備中です"
        data-testid="kind-btn-radial"
      >
        <CircleDot :size="16" class="ui-icon" aria-hidden="true" />
        <span>Radial</span>
        <span class="editor-toolbar__badge" aria-hidden="true">準備中</span>
      </button>
      <button
        type="button"
        class="editor-toolbar__kind-btn editor-toolbar__kind-btn--upcoming"
        disabled
        aria-label="Conic（準備中）"
        title="Conic グラデーション編集は準備中です"
        data-testid="kind-btn-conic"
      >
        <ChartPie :size="16" class="ui-icon" aria-hidden="true" />
        <span>Conic</span>
        <span class="editor-toolbar__badge" aria-hidden="true">準備中</span>
      </button>
    </div>

    <div class="editor-toolbar__actions">
      <button
        type="button"
        class="ui-button ui-button--primary editor-toolbar__copy-btn"
        :disabled="!canCopy"
        data-testid="toolbar-copy-css"
        @click="emit('copy')"
      >
        <Check v-if="copyStatus === 'copied'" :size="16" class="ui-icon" aria-hidden="true" />
        <Copy v-else :size="16" class="ui-icon" aria-hidden="true" />
        <span>{{ copyStatus === 'copied' ? 'コピーしました' : 'CSSをコピー' }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.editor-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  min-height: var(--toolbar-height);
  padding: var(--space-xs) var(--space-lg);
  background-color: var(--color-surface-subtle);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}

.editor-toolbar__kinds {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-bg);
  min-width: 0;
  overflow-x: auto;
}

.editor-toolbar__kind-btn {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  min-height: 1.875rem;
  padding: 0 var(--space-sm);
  border: 0;
  border-radius: var(--radius-sm);
  background-color: transparent;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}

.editor-toolbar__kind-btn[aria-pressed='true'] {
  background-color: var(--color-control);
  color: var(--color-text);
}

.editor-toolbar__kind-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.editor-toolbar__badge {
  padding: 1px 5px;
  border-radius: var(--radius-xs);
  background-color: var(--color-surface);
  color: var(--color-text-muted);
  font-size: 0.65rem;
  font-weight: 500;
}

.editor-toolbar__actions {
  display: inline-flex;
  align-items: center;
  gap: var(--space-sm);
  flex-shrink: 0;
}

.editor-toolbar__copy-btn {
  min-height: var(--size-control-sm);
  padding: var(--space-2xs) var(--space-md);
  font-size: var(--text-xs);
}

@media (max-width: 639px) {
  .editor-toolbar {
    padding: var(--space-xs) var(--space-sm);
    gap: var(--space-xs);
  }

  .editor-toolbar__kind-btn {
    padding: 0 var(--space-xs);
  }

  .editor-toolbar__copy-btn {
    padding: var(--space-2xs) var(--space-sm);
  }

  .editor-toolbar__badge {
    display: none;
  }
}

@media (pointer: coarse) {
  .editor-toolbar__kind-btn,
  .editor-toolbar__copy-btn {
    min-height: var(--size-touch-target);
  }
}
</style>
