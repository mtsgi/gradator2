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
import { createGestureId } from './gesture-id.ts';
import UiColorArea2d, { type SaturationValuePayload } from './UiColorArea2d.vue';
import UiNumberField from './UiNumberField.vue';
import UiSlider from './UiSlider.vue';

export type ColorPickerLiveSource = 'area' | 'hue' | 'alpha';
export type ColorPickerSource = ColorPickerLiveSource | 'channel' | 'hex' | 'space';

export interface ColorPickerEventMeta {
  readonly source: ColorPickerSource;
  readonly gestureId: number;
  readonly sessionKey?: string;
}

interface ActiveLiveGesture {
  readonly source: ColorPickerLiveSource;
  readonly gestureId: number;
  readonly sessionKey?: string;
}

interface UiColorEditorPanelProps {
  modelValue: Color;
  label: string;
  sessionKey?: string;
  disabled?: boolean;
}

const props = withDefaults(defineProps<UiColorEditorPanelProps>(), {
  sessionKey: undefined,
  disabled: false,
});

const emit = defineEmits<{
  'update:modelValue': [color: Color, meta: ColorPickerEventMeta];
  commit: [color: Color, meta: ColorPickerEventMeta];
  cancel: [meta: ColorPickerEventMeta];
}>();

const MAX_ORPHANED_SUPERSEDED = 1024;

const sessionHsv = ref<HsvColor>(derivePickerHsv(props.modelValue, null, { resetSession: true }));

const formattedHex = computed(() => colorToHex(props.modelValue));
const hexInput = ref(formattedHex.value);
const isHexDirty = ref(false);
const hexError = ref(false);

let lastEmittedColor: Color | null = null;
let activeLive: ActiveLiveGesture | null = null;
const supersededGestureIds = new Set<number>();

function markGestureSuperseded(gestureId: number): void {
  supersededGestureIds.add(gestureId);
  if (supersededGestureIds.size > MAX_ORPHANED_SUPERSEDED) {
    const oldest = supersededGestureIds.values().next().value;
    if (oldest !== undefined) {
      supersededGestureIds.delete(oldest);
    }
  }
}

function buildMeta(
  source: ColorPickerSource,
  gestureId: number,
  sessionKeyOverride?: string,
): ColorPickerEventMeta {
  const sessionKey = sessionKeyOverride ?? props.sessionKey;
  return sessionKey === undefined ? { source, gestureId } : { source, gestureId, sessionKey };
}

function commitActiveLiveEdit(expected?: {
  readonly source?: ColorPickerLiveSource;
  readonly gestureId?: number;
  readonly markSuperseded?: boolean;
}): void {
  if (activeLive === null) {
    return;
  }
  if (expected?.source !== undefined && activeLive.source !== expected.source) {
    return;
  }
  if (expected?.gestureId !== undefined && activeLive.gestureId !== expected.gestureId) {
    return;
  }
  const finished = activeLive;
  activeLive = null;
  if (expected?.markSuperseded === true) {
    markGestureSuperseded(finished.gestureId);
  }
  emit(
    'commit',
    props.modelValue,
    buildMeta(finished.source, finished.gestureId, finished.sessionKey),
  );
}

watch(
  () => props.sessionKey,
  () => {
    commitActiveLiveEdit({ markSuperseded: true });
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

const opaquePreviewCss = computed(() => formatColorCss(withColorAlpha(props.modelValue, 1)));
const alphaPercent = computed(() => Number((props.modelValue.alpha * 100).toFixed(2)));

const hueTrackStyle: CSSProperties = {
  background:
    'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
};

const alphaTrackStyle = computed<CSSProperties>(() => ({
  background: `linear-gradient(to right, transparent 0%, ${opaquePreviewCss.value} 100%)`,
}));

function emitLiveColor(nextColor: Color, source: ColorPickerLiveSource, gestureId: number): void {
  if (supersededGestureIds.has(gestureId)) {
    return;
  }
  if (activeLive !== null && activeLive.gestureId !== gestureId) {
    commitActiveLiveEdit({ markSuperseded: true });
  }
  lastEmittedColor = nextColor;
  activeLive = { source, gestureId, sessionKey: props.sessionKey };
  emit('update:modelValue', nextColor, buildMeta(source, gestureId));
}

function emitCommittedColor(nextColor: Color, source: ColorPickerSource): void {
  commitActiveLiveEdit({ markSuperseded: true });
  lastEmittedColor = nextColor;
  const meta = buildMeta(source, createGestureId());
  emit('update:modelValue', nextColor, meta);
  emit('commit', nextColor, meta);
}

function cancelActiveLiveEdit(source: ColorPickerLiveSource, gestureId: number): void {
  if (supersededGestureIds.delete(gestureId)) {
    return;
  }
  if (activeLive === null || activeLive.source !== source || activeLive.gestureId !== gestureId) {
    return;
  }
  const canceled = activeLive;
  activeLive = null;
  lastEmittedColor = null;
  emit('cancel', buildMeta(canceled.source, canceled.gestureId, canceled.sessionKey));
  sessionHsv.value = derivePickerHsv(props.modelValue, null, { resetSession: true });
}

function handleAreaUpdate(payload: SaturationValuePayload, gestureId: number): void {
  if (supersededGestureIds.has(gestureId)) {
    return;
  }
  const nextHsv: HsvColor = {
    h: sessionHsv.value.h,
    s: payload.saturation,
    v: payload.value,
    alpha: props.modelValue.alpha,
  };
  sessionHsv.value = nextHsv;
  emitLiveColor(hsvToColor(nextHsv, props.modelValue.space), 'area', gestureId);
}

function handleAreaCommit(payload: SaturationValuePayload, gestureId: number): void {
  if (supersededGestureIds.delete(gestureId)) {
    return;
  }
  if (activeLive !== null && activeLive.gestureId !== gestureId) {
    return;
  }
  const nextHsv: HsvColor = {
    h: sessionHsv.value.h,
    s: payload.saturation,
    v: payload.value,
    alpha: props.modelValue.alpha,
  };
  sessionHsv.value = nextHsv;
  const nextColor = hsvToColor(nextHsv, props.modelValue.space);
  if (!isSameColorValue(nextColor, props.modelValue)) {
    emitLiveColor(nextColor, 'area', gestureId);
  }
  commitActiveLiveEdit({ source: 'area', gestureId });
}

function handleHueUpdate(hue: number, gestureId: number): void {
  if (supersededGestureIds.has(gestureId)) {
    return;
  }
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
  emitLiveColor(nextColor, 'hue', gestureId);
}

function handleHueCommit(hue: number, gestureId: number): void {
  if (supersededGestureIds.delete(gestureId)) {
    return;
  }
  if (activeLive !== null && activeLive.gestureId !== gestureId) {
    return;
  }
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
    emitLiveColor(nextColor, 'hue', gestureId);
  }
  commitActiveLiveEdit({ source: 'hue', gestureId });
}

function handleAlphaSliderUpdate(percent: number, gestureId: number): void {
  if (supersededGestureIds.has(gestureId)) {
    return;
  }
  // Alpha-only update: preserve Color.space and exact RGB/HSL channels without HSV conversion
  const nextColor = withColorAlpha(props.modelValue, percent / 100);
  sessionHsv.value = { ...sessionHsv.value, alpha: nextColor.alpha };
  emitLiveColor(nextColor, 'alpha', gestureId);
}

function handleAlphaSliderCommit(percent: number, gestureId: number): void {
  if (supersededGestureIds.delete(gestureId)) {
    return;
  }
  if (activeLive !== null && activeLive.gestureId !== gestureId) {
    return;
  }
  const nextColor = withColorAlpha(props.modelValue, percent / 100);
  sessionHsv.value = { ...sessionHsv.value, alpha: nextColor.alpha };
  if (!isSameColorValue(nextColor, props.modelValue)) {
    emitLiveColor(nextColor, 'alpha', gestureId);
  }
  commitActiveLiveEdit({ source: 'alpha', gestureId });
}

function handleAlphaNumberUpdate(percent: number): void {
  const nextColor = withColorAlpha(props.modelValue, percent / 100);
  sessionHsv.value = { ...sessionHsv.value, alpha: nextColor.alpha };
  if (!isSameColorValue(nextColor, props.modelValue)) {
    emitCommittedColor(nextColor, 'channel');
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
  emitCommittedColor(nextColor, 'channel');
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
  emitCommittedColor(nextColor, 'channel');
}

function handleColorSpaceChange(targetSpace: ColorSpace): void {
  if (props.disabled || props.modelValue.space === targetSpace) {
    return;
  }
  commitActiveLiveEdit({ markSuperseded: true });
  const converted = convertColorSpace(props.modelValue, targetSpace, sessionHsv.value.h);
  sessionHsv.value = derivePickerHsv(converted, sessionHsv.value);
  emitCommittedColor(converted, 'space');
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
    emitCommittedColor(parsed, 'hex');
  }
}

function flushPending(): void {
  commitHexInput();
  commitActiveLiveEdit({ markSuperseded: true });
}

function resetSession(): void {
  if (activeLive !== null) {
    markGestureSuperseded(activeLive.gestureId);
    activeLive = null;
  }
  lastEmittedColor = null;
  sessionHsv.value = derivePickerHsv(props.modelValue, null, { resetSession: true });
  hexInput.value = formattedHex.value;
  isHexDirty.value = false;
  hexError.value = false;
}

function clearHexError(): void {
  hexError.value = false;
}

defineExpose({
  flushPending,
  resetSession,
  clearHexError,
});

onBeforeUnmount(() => {
  commitActiveLiveEdit({ markSuperseded: true });
});
</script>

<template>
  <div class="ui-color-editor" :data-disabled="disabled ? '' : undefined">
    <UiColorArea2d
      :hue="sessionHsv.h"
      :saturation="sessionHsv.s"
      :value="sessionHsv.v"
      :disabled="disabled"
      :aria-label="`${label} の彩度と明度`"
      @update:sv="handleAreaUpdate"
      @commit="handleAreaCommit"
      @cancel="(gestureId) => cancelActiveLiveEdit('area', gestureId)"
    />

    <div class="ui-color-editor__slider-group">
      <div class="ui-color-editor__row-header">
        <span class="ui-color-editor__label">色相 (Hue)</span>
        <span class="ui-color-editor__value">{{ Math.round(sessionHsv.h) }}°</span>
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
        @cancel="(gestureId) => cancelActiveLiveEdit('hue', gestureId)"
      />
    </div>

    <div class="ui-color-editor__slider-group">
      <div class="ui-color-editor__row-header">
        <span class="ui-color-editor__label">不透明度 (Alpha)</span>
        <span class="ui-color-editor__value">{{ Math.round(alphaPercent) }}%</span>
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
        @cancel="(gestureId) => cancelActiveLiveEdit('alpha', gestureId)"
      />
    </div>

    <div class="ui-color-editor__meta-row">
      <label class="ui-color-editor__hex-field">
        <span class="ui-color-editor__label">HEX</span>
        <input
          type="text"
          class="ui-color-editor__hex-input"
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

      <div class="ui-color-editor__space-group">
        <span class="ui-color-editor__label">色空間</span>
        <div class="ui-color-editor__space-toggle" role="group" :aria-label="`${label} 色空間`">
          <button
            type="button"
            class="ui-color-editor__space-btn"
            :aria-pressed="modelValue.space === 'srgb'"
            :disabled="disabled"
            @click="handleColorSpaceChange('srgb')"
          >
            sRGB
          </button>
          <button
            type="button"
            class="ui-color-editor__space-btn"
            :aria-pressed="modelValue.space === 'hsl'"
            :disabled="disabled"
            @click="handleColorSpaceChange('hsl')"
          >
            HSL
          </button>
        </div>
      </div>
    </div>

    <p v-if="hexError" class="ui-color-editor__error" role="status">
      有効なHEX形式（例: #38bdf8）を入力してください。
    </p>

    <div v-if="modelValue.space === 'srgb'" class="ui-color-editor__channels">
      <div class="ui-color-editor__channel">
        <span class="ui-color-editor__label">R</span>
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
      <div class="ui-color-editor__channel">
        <span class="ui-color-editor__label">G</span>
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
      <div class="ui-color-editor__channel">
        <span class="ui-color-editor__label">B</span>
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
      <div class="ui-color-editor__channel">
        <span class="ui-color-editor__label">A</span>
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

    <div v-else class="ui-color-editor__channels">
      <div class="ui-color-editor__channel">
        <span class="ui-color-editor__label">H</span>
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
      <div class="ui-color-editor__channel">
        <span class="ui-color-editor__label">S</span>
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
      <div class="ui-color-editor__channel">
        <span class="ui-color-editor__label">L</span>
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
      <div class="ui-color-editor__channel">
        <span class="ui-color-editor__label">A</span>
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
</template>

<style scoped>
.ui-color-editor {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.ui-color-editor__slider-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
}

.ui-color-editor__row-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.ui-color-editor__label {
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--color-text-muted);
}

.ui-color-editor__value {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  color: var(--color-text-subtle);
}

.ui-color-editor__meta-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--space-sm);
  align-items: end;
}

.ui-color-editor__hex-field,
.ui-color-editor__space-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
}

.ui-color-editor__hex-input {
  width: 100%;
  min-height: var(--size-control-sm);
  padding: var(--space-2xs) var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-subtle);
  color: var(--color-text);
  font-family: var(--font-mono);
  font-size: var(--text-sm);
}

.ui-color-editor__hex-input[aria-invalid='true'] {
  border-color: var(--color-danger);
}

.ui-color-editor__space-toggle {
  display: inline-flex;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-subtle);
  overflow: hidden;
}

.ui-color-editor__space-btn {
  min-height: var(--size-control-sm);
  padding: 0 var(--space-sm);
  border: 0;
  background-color: transparent;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
}

.ui-color-editor__space-btn[aria-pressed='true'] {
  background-color: var(--color-accent-subtle);
  color: var(--color-accent-hover);
}

.ui-color-editor__error {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-danger);
}

.ui-color-editor__channels {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-sm);
}

.ui-color-editor__channel {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
}

@media (pointer: coarse) {
  .ui-color-editor__hex-input,
  .ui-color-editor__space-btn {
    min-height: var(--size-touch-target);
  }
}
</style>
