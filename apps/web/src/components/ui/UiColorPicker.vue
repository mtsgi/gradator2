<script setup lang="ts">
import type { Color, ColorSpace } from '@gradator/core';
import { computed, onBeforeUnmount, ref, watch, type CSSProperties } from 'vue';
import {
  colorToHex,
  convertColorSpace,
  derivePickerHsv,
  formatColorCss,
  hsvToColor,
  isSameColorValue,
  normalizeHue,
  parseHexColor,
  withColorAlpha,
  withHslChannel,
  withSrgbChannel,
  type HsvColor,
} from '../../lib/color-adapter.ts';
import UiColorArea2d, { type SaturationValuePayload } from './UiColorArea2d.vue';
import UiNumberField from './UiNumberField.vue';
import UiPopover from './UiPopover.vue';
import UiSlider from './UiSlider.vue';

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
  'update:modelValue': [color: Color];
  commit: [color: Color];
  cancel: [];
}>();

const isOpen = ref(false);
const sessionHsv = ref<HsvColor>(derivePickerHsv(props.modelValue, null, { resetSession: true }));

const formattedHex = computed(() => colorToHex(props.modelValue));
const hexInput = ref(formattedHex.value);
const isHexDirty = ref(false);
const hexError = ref(false);

let lastEmittedColor: Color | null = null;
let hasPendingLiveEdit = false;

watch(
  () => props.sessionKey,
  () => {
    if (hasPendingLiveEdit) {
      hasPendingLiveEdit = false;
      emit('commit', props.modelValue);
    }
    lastEmittedColor = null;
    sessionHsv.value = derivePickerHsv(props.modelValue, null, { resetSession: true });
    hexInput.value = formattedHex.value;
    isHexDirty.value = false;
    hexError.value = false;
  },
);

watch(
  () => props.modelValue,
  (nextColor) => {
    const isInternalReflection =
      lastEmittedColor !== null && isSameColorValue(nextColor, lastEmittedColor);
    if (!isInternalReflection) {
      lastEmittedColor = null;
      sessionHsv.value = derivePickerHsv(nextColor, null, { resetSession: true });
    }
    if (!isHexDirty.value) {
      hexInput.value = colorToHex(nextColor);
      hexError.value = false;
    }
  },
);

const previewCss = computed(() => formatColorCss(props.modelValue));
const opaquePreviewCss = computed(() => formatColorCss(withColorAlpha(props.modelValue, 1)));
const alphaPercent = computed(() => Number((props.modelValue.alpha * 100).toFixed(2)));

const hueTrackStyle: CSSProperties = {
  background:
    'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
};

const alphaTrackStyle = computed<CSSProperties>(() => ({
  background: `linear-gradient(to right, transparent 0%, ${opaquePreviewCss.value} 100%)`,
}));

function emitLiveColor(nextColor: Color): void {
  lastEmittedColor = nextColor;
  hasPendingLiveEdit = true;
  emit('update:modelValue', nextColor);
}

function emitCommittedColor(nextColor: Color): void {
  lastEmittedColor = nextColor;
  hasPendingLiveEdit = false;
  emit('update:modelValue', nextColor);
  emit('commit', nextColor);
}

function commitActiveLiveEdit(): void {
  if (!hasPendingLiveEdit) {
    return;
  }
  hasPendingLiveEdit = false;
  emit('commit', props.modelValue);
}

function cancelActiveLiveEdit(): void {
  hasPendingLiveEdit = false;
  lastEmittedColor = null;
  emit('cancel');
  sessionHsv.value = derivePickerHsv(props.modelValue, null, { resetSession: true });
}

function handleAreaUpdate(payload: SaturationValuePayload): void {
  const nextHsv: HsvColor = {
    h: sessionHsv.value.h,
    s: payload.saturation,
    v: payload.value,
    alpha: props.modelValue.alpha,
  };
  sessionHsv.value = nextHsv;
  emitLiveColor(hsvToColor(nextHsv, props.modelValue.space));
}

function handleAreaCommit(payload: SaturationValuePayload): void {
  const nextHsv: HsvColor = {
    h: sessionHsv.value.h,
    s: payload.saturation,
    v: payload.value,
    alpha: props.modelValue.alpha,
  };
  sessionHsv.value = nextHsv;
  const nextColor = hsvToColor(nextHsv, props.modelValue.space);
  if (!isSameColorValue(nextColor, props.modelValue)) {
    emitLiveColor(nextColor);
  }
  commitActiveLiveEdit();
}

function handleHueUpdate(hue: number): void {
  const nextHue = normalizeHue(hue);
  const nextHsv: HsvColor = {
    ...sessionHsv.value,
    h: nextHue,
    alpha: props.modelValue.alpha,
  };
  sessionHsv.value = nextHsv;
  const nextColor =
    props.modelValue.space === 'hsl'
      ? withHslChannel(props.modelValue, 'h', nextHue)
      : hsvToColor(nextHsv, props.modelValue.space);
  emitLiveColor(nextColor);
}

function handleHueCommit(hue: number): void {
  const nextHue = normalizeHue(hue);
  const nextHsv: HsvColor = {
    ...sessionHsv.value,
    h: nextHue,
    alpha: props.modelValue.alpha,
  };
  sessionHsv.value = nextHsv;
  const nextColor =
    props.modelValue.space === 'hsl'
      ? withHslChannel(props.modelValue, 'h', nextHue)
      : hsvToColor(nextHsv, props.modelValue.space);
  if (!isSameColorValue(nextColor, props.modelValue)) {
    emitLiveColor(nextColor);
  }
  commitActiveLiveEdit();
}

function handleAlphaSliderUpdate(percent: number): void {
  // Alpha-only update: preserve Color.space and exact RGB/HSL channels without HSV conversion
  const nextColor = withColorAlpha(props.modelValue, percent / 100);
  sessionHsv.value = { ...sessionHsv.value, alpha: nextColor.alpha };
  emitLiveColor(nextColor);
}

function handleAlphaSliderCommit(percent: number): void {
  const nextColor = withColorAlpha(props.modelValue, percent / 100);
  sessionHsv.value = { ...sessionHsv.value, alpha: nextColor.alpha };
  if (!isSameColorValue(nextColor, props.modelValue)) {
    emitLiveColor(nextColor);
  }
  commitActiveLiveEdit();
}

function handleAlphaNumberUpdate(percent: number): void {
  const nextColor = withColorAlpha(props.modelValue, percent / 100);
  sessionHsv.value = { ...sessionHsv.value, alpha: nextColor.alpha };
  if (!isSameColorValue(nextColor, props.modelValue)) {
    emitCommittedColor(nextColor);
  }
}

function handleSrgbChannelUpdate(channel: 'r' | 'g' | 'b', value: number): void {
  if (props.modelValue.space !== 'srgb') {
    return;
  }
  const nextColor = withSrgbChannel(props.modelValue, channel, value);
  if (isSameColorValue(nextColor, props.modelValue)) {
    return;
  }
  sessionHsv.value = derivePickerHsv(nextColor, sessionHsv.value);
  emitCommittedColor(nextColor);
}

function handleHslChannelUpdate(channel: 'h' | 's' | 'l', value: number): void {
  if (props.modelValue.space !== 'hsl') {
    return;
  }
  const nextColor = withHslChannel(props.modelValue, channel, value);
  if (isSameColorValue(nextColor, props.modelValue)) {
    return;
  }
  sessionHsv.value = derivePickerHsv(nextColor, sessionHsv.value);
  emitCommittedColor(nextColor);
}

function handleColorSpaceChange(targetSpace: ColorSpace): void {
  if (props.disabled || props.modelValue.space === targetSpace) {
    return;
  }
  commitActiveLiveEdit();
  const converted = convertColorSpace(props.modelValue, targetSpace, sessionHsv.value.h);
  sessionHsv.value = derivePickerHsv(converted, sessionHsv.value);
  emitCommittedColor(converted);
}

function handleHexInput(event: Event): void {
  const target = event.target as HTMLInputElement;
  hexInput.value = target.value;
  isHexDirty.value = true;
  hexError.value = false;
}

function commitHexInput(): void {
  if (!isHexDirty.value) {
    return;
  }
  const trimmed = hexInput.value.trim();
  // Avoid unwanted 8-bit quantization or updates when the displayed HEX was not changed
  if (trimmed.toLowerCase() === formattedHex.value.toLowerCase()) {
    hexInput.value = formattedHex.value;
    isHexDirty.value = false;
    hexError.value = false;
    return;
  }

  const parsed = parseHexColor(
    trimmed,
    props.modelValue.space,
    props.modelValue.alpha,
    sessionHsv.value.h,
  );
  isHexDirty.value = false;

  if (parsed === null) {
    hexInput.value = formattedHex.value;
    hexError.value = true;
    return;
  }

  hexError.value = false;
  sessionHsv.value = derivePickerHsv(parsed, sessionHsv.value);
  hexInput.value = colorToHex(parsed);
  if (!isSameColorValue(parsed, props.modelValue)) {
    emitCommittedColor(parsed);
  }
}

function handlePopoverOpenChange(nextOpen: boolean): void {
  isOpen.value = nextOpen;
  if (nextOpen) {
    hexError.value = false;
    return;
  }
  commitHexInput();
  commitActiveLiveEdit();
}

onBeforeUnmount(() => {
  commitActiveLiveEdit();
});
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

    <div class="ui-color-picker__panel">
      <UiColorArea2d
        :hue="sessionHsv.h"
        :saturation="sessionHsv.s"
        :value="sessionHsv.v"
        :disabled="disabled"
        :aria-label="`${label} の彩度と明度`"
        @update:sv="handleAreaUpdate"
        @commit="handleAreaCommit"
        @cancel="cancelActiveLiveEdit"
      />

      <div class="ui-color-picker__slider-group">
        <div class="ui-color-picker__row-header">
          <span class="ui-color-picker__label">色相 (Hue)</span>
          <span class="ui-color-picker__value">{{ Math.round(sessionHsv.h) }}°</span>
        </div>
        <UiSlider
          :model-value="Math.round(sessionHsv.h)"
          :min="0"
          :max="359"
          :step="1"
          :disabled="disabled"
          :aria-label="`${label} 色相`"
          :aria-valuetext="`${Math.round(sessionHsv.h)}度`"
          :track-style="hueTrackStyle"
          hide-range
          @update:model-value="handleHueUpdate"
          @commit="handleHueCommit"
          @cancel="cancelActiveLiveEdit"
        />
      </div>

      <div class="ui-color-picker__slider-group">
        <div class="ui-color-picker__row-header">
          <span class="ui-color-picker__label">不透明度 (Alpha)</span>
          <span class="ui-color-picker__value">{{ Math.round(alphaPercent) }}%</span>
        </div>
        <UiSlider
          :model-value="Math.round(alphaPercent)"
          :min="0"
          :max="100"
          :step="1"
          :disabled="disabled"
          :aria-label="`${label} 不透明度`"
          :aria-valuetext="`${Math.round(alphaPercent)}%`"
          :track-style="alphaTrackStyle"
          checkerboard
          hide-range
          @update:model-value="handleAlphaSliderUpdate"
          @commit="handleAlphaSliderCommit"
          @cancel="cancelActiveLiveEdit"
        />
      </div>

      <div class="ui-color-picker__meta-row">
        <label class="ui-color-picker__hex-field">
          <span class="ui-color-picker__label">HEX</span>
          <input
            type="text"
            class="ui-color-picker__hex-input"
            :value="hexInput"
            :disabled="disabled"
            :aria-label="`${label} HEX入力`"
            :aria-invalid="hexError ? 'true' : undefined"
            spellcheck="false"
            autocomplete="off"
            @input="handleHexInput"
            @blur="commitHexInput"
            @keydown.enter.prevent="commitHexInput"
          />
        </label>

        <div class="ui-color-picker__space-group">
          <span class="ui-color-picker__label">色空間</span>
          <div class="ui-color-picker__space-toggle" role="group" :aria-label="`${label} 色空間`">
            <button
              type="button"
              class="ui-color-picker__space-btn"
              :aria-pressed="modelValue.space === 'srgb'"
              :disabled="disabled"
              @click="handleColorSpaceChange('srgb')"
            >
              sRGB
            </button>
            <button
              type="button"
              class="ui-color-picker__space-btn"
              :aria-pressed="modelValue.space === 'hsl'"
              :disabled="disabled"
              @click="handleColorSpaceChange('hsl')"
            >
              HSL
            </button>
          </div>
        </div>
      </div>

      <p v-if="hexError" class="ui-color-picker__error" role="status">
        有効なHEX形式（例: #38bdf8）を入力してください。
      </p>

      <div v-if="modelValue.space === 'srgb'" class="ui-color-picker__channels">
        <div class="ui-color-picker__channel">
          <span class="ui-color-picker__label">R</span>
          <UiNumberField
            :model-value="modelValue.r"
            :min="0"
            :max="255"
            :step="1"
            :disabled="disabled"
            :aria-label="`${label} R`"
            @update:model-value="handleSrgbChannelUpdate('r', $event)"
          />
        </div>
        <div class="ui-color-picker__channel">
          <span class="ui-color-picker__label">G</span>
          <UiNumberField
            :model-value="modelValue.g"
            :min="0"
            :max="255"
            :step="1"
            :disabled="disabled"
            :aria-label="`${label} G`"
            @update:model-value="handleSrgbChannelUpdate('g', $event)"
          />
        </div>
        <div class="ui-color-picker__channel">
          <span class="ui-color-picker__label">B</span>
          <UiNumberField
            :model-value="modelValue.b"
            :min="0"
            :max="255"
            :step="1"
            :disabled="disabled"
            :aria-label="`${label} B`"
            @update:model-value="handleSrgbChannelUpdate('b', $event)"
          />
        </div>
        <div class="ui-color-picker__channel">
          <span class="ui-color-picker__label">A</span>
          <UiNumberField
            :model-value="alphaPercent"
            :min="0"
            :max="100"
            :step="1"
            suffix="%"
            :disabled="disabled"
            :aria-label="`${label} Alpha数値`"
            @update:model-value="handleAlphaNumberUpdate($event)"
          />
        </div>
      </div>

      <div v-else class="ui-color-picker__channels">
        <div class="ui-color-picker__channel">
          <span class="ui-color-picker__label">H</span>
          <UiNumberField
            :model-value="modelValue.h"
            :min="0"
            :max="359"
            :step="1"
            suffix="°"
            :disabled="disabled"
            :aria-label="`${label} H`"
            @update:model-value="handleHslChannelUpdate('h', $event)"
          />
        </div>
        <div class="ui-color-picker__channel">
          <span class="ui-color-picker__label">S</span>
          <UiNumberField
            :model-value="modelValue.s"
            :min="0"
            :max="100"
            :step="1"
            suffix="%"
            :disabled="disabled"
            :aria-label="`${label} S`"
            @update:model-value="handleHslChannelUpdate('s', $event)"
          />
        </div>
        <div class="ui-color-picker__channel">
          <span class="ui-color-picker__label">L</span>
          <UiNumberField
            :model-value="modelValue.l"
            :min="0"
            :max="100"
            :step="1"
            suffix="%"
            :disabled="disabled"
            :aria-label="`${label} L`"
            @update:model-value="handleHslChannelUpdate('l', $event)"
          />
        </div>
        <div class="ui-color-picker__channel">
          <span class="ui-color-picker__label">A</span>
          <UiNumberField
            :model-value="alphaPercent"
            :min="0"
            :max="100"
            :step="1"
            suffix="%"
            :disabled="disabled"
            :aria-label="`${label} Alpha数値`"
            @update:model-value="handleAlphaNumberUpdate($event)"
          />
        </div>
      </div>
    </div>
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

.ui-color-picker__panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.ui-color-picker__slider-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
}

.ui-color-picker__row-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.ui-color-picker__label {
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--color-text-muted);
}

.ui-color-picker__value {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  color: var(--color-text-subtle);
}

.ui-color-picker__meta-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--space-sm);
  align-items: end;
}

.ui-color-picker__hex-field,
.ui-color-picker__space-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
}

.ui-color-picker__hex-input {
  width: 100%;
  min-height: var(--size-control-sm);
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-subtle);
  color: var(--color-text);
  font-family: var(--font-mono);
  font-size: var(--text-sm);
}

.ui-color-picker__hex-input[aria-invalid='true'] {
  border-color: var(--color-danger);
}

.ui-color-picker__space-toggle {
  display: inline-flex;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-subtle);
  overflow: hidden;
}

.ui-color-picker__space-btn {
  min-height: var(--size-control-sm);
  padding: 0 var(--space-sm);
  border: 0;
  background-color: transparent;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
}

.ui-color-picker__space-btn[aria-pressed='true'] {
  background-color: var(--color-accent-subtle);
  color: var(--color-accent);
}

.ui-color-picker__error {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-danger);
}

.ui-color-picker__channels {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-sm);
}

.ui-color-picker__channel {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
}

@media (pointer: coarse) {
  .ui-color-picker__hex-input,
  .ui-color-picker__space-btn {
    min-height: var(--size-touch-target);
  }
}
</style>
