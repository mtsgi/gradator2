<script setup lang="ts">
import type { Color } from '@gradator/core';
import { computed, ref } from 'vue';
import { colorToHex, formatColorCss } from '../../lib/color-adapter.ts';
import UiColorEditorPanel, {
  type ColorPickerEventMeta,
  type ColorPickerLiveSource,
  type ColorPickerSource,
} from './UiColorEditorPanel.vue';
import UiPopover from './UiPopover.vue';

export type { ColorPickerEventMeta, ColorPickerLiveSource, ColorPickerSource };

interface UiColorPickerProps {
  modelValue: Color;
  label: string;
  sessionKey?: string;
  disabled?: boolean;
}

const props = withDefaults(defineProps<UiColorPickerProps>(), {
  sessionKey: undefined,
  disabled: false,
});

const emit = defineEmits<{
  'update:modelValue': [color: Color, meta: ColorPickerEventMeta];
  commit: [color: Color, meta: ColorPickerEventMeta];
  cancel: [meta: ColorPickerEventMeta];
}>();

const isOpen = ref(false);
const panelRef = ref<InstanceType<typeof UiColorEditorPanel> | null>(null);

const formattedHex = computed(() => colorToHex(props.modelValue));
const previewCss = computed(() => formatColorCss(props.modelValue));

function handlePopoverOpenChange(nextOpen: boolean): void {
  isOpen.value = nextOpen;
  if (nextOpen) {
    panelRef.value?.clearHexError();
    return;
  }
  panelRef.value?.flushPending();
}
</script>

<template>
  <UiPopover
    :open="isOpen"
    :content-label="`${label} の色編集`"
    @update:open="handlePopoverOpenChange"
  >
    <template #trigger>
      <button
        type="button"
        class="ui-color-picker__trigger"
        :disabled="disabled"
        :aria-label="`${label} の色を選択 (${formattedHex})`"
      >
        <span class="ui-color-picker__swatch checkerboard-bg" aria-hidden="true">
          <span class="ui-color-picker__swatch-fill" :style="{ backgroundColor: previewCss }" />
        </span>
        <span class="ui-color-picker__trigger-meta">
          <span class="ui-color-picker__trigger-hex">{{ formattedHex }}</span>
          <span class="ui-color-picker__trigger-space">{{ modelValue.space }}</span>
        </span>
      </button>
    </template>

    <UiColorEditorPanel
      ref="panelRef"
      :model-value="modelValue"
      :label="label"
      :session-key="sessionKey"
      :disabled="disabled"
      @update:model-value="(nextColor, meta) => emit('update:modelValue', nextColor, meta)"
      @commit="(nextColor, meta) => emit('commit', nextColor, meta)"
      @cancel="(meta) => emit('cancel', meta)"
    />
  </UiPopover>
</template>

<style scoped>
.ui-color-picker__trigger {
  display: inline-flex;
  align-items: center;
  gap: var(--space-sm);
  min-height: var(--size-touch-target);
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-subtle);
  color: var(--color-text);
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--easing-standard),
    border-color var(--duration-fast) var(--easing-standard);
}

.ui-color-picker__trigger:hover:not(:disabled) {
  background-color: var(--color-surface-elevated);
  border-color: var(--color-border-strong);
}

.ui-color-picker__trigger:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.ui-color-picker__swatch {
  position: relative;
  display: block;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: var(--radius-xs);
  border: 1px solid var(--color-border-strong);
  overflow: hidden;
  flex-shrink: 0;
}

.ui-color-picker__swatch-fill {
  position: absolute;
  inset: 0;
}

.ui-color-picker__trigger-meta {
  display: inline-flex;
  align-items: baseline;
  gap: var(--space-xs);
}

.ui-color-picker__trigger-hex {
  font-family: var(--font-mono);
  font-size: var(--text-sm);
}

.ui-color-picker__trigger-space {
  font-size: var(--text-xs);
  color: var(--color-text-muted);
  text-transform: uppercase;
}
</style>
