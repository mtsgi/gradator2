<script setup lang="ts">
import { angle, type Angle, type AngleUnit, type ConicGradient } from '@gradator/core';
import { RotateCcw } from '@lucide/vue';
import { computed } from 'vue';
import {
  CONIC_ANGLE_UNITS,
  convertConicAngleUnit,
  getConicInputStep,
  resolveConicStartAngleDegrees,
  wrapAngleInUnit,
} from '../../lib/conic-geometry.ts';
import {
  isSameCenterPositionPercent,
  resolveRadialPositionAxis,
} from '../../lib/radial-geometry.ts';
import UiNumberField from '../ui/UiNumberField.vue';
import AngleDial from './AngleDial.vue';

interface ConicInspectorControlsProps {
  gradient: ConicGradient;
  previewWidth: number;
  previewHeight: number;
}

const props = defineProps<ConicInspectorControlsProps>();

const emit = defineEmits<{
  'update:angleLive': [nextAngle: Angle, gestureId: number];
  'commit:angleLive': [nextAngle: Angle, gestureId: number];
  'cancel:angleLive': [gestureId: number];
  'update:angleDiscrete': [nextAngle: Angle];
  'update:angleUnit': [unit: AngleUnit];
  'update:positionAxisPercent': [axis: 'x' | 'y', percent: number];
  'reset:position': [];
}>();

const ANGLE_FORMAT_OPTIONS: Intl.NumberFormatOptions = {
  maximumFractionDigits: 4,
};

const isAngleOmitted = computed(() => props.gradient.angle === undefined);
const activeAngleUnit = computed<AngleUnit>(() => props.gradient.angle?.unit ?? 'deg');
const activeAngleValue = computed<number>(() => props.gradient.angle?.value ?? 0);
const activeAngleStep = computed<number>(() => getConicInputStep(activeAngleUnit.value));

const effectiveAngleDegrees = computed<number>(
  () => resolveConicStartAngleDegrees(props.gradient.angle) ?? 0,
);

const posX = computed(() =>
  resolveRadialPositionAxis(props.gradient.position?.x, props.previewWidth, 'x'),
);
const posY = computed(() =>
  resolveRadialPositionAxis(props.gradient.position?.y, props.previewHeight, 'y'),
);

const isAtDefaultCenter = computed(() =>
  isSameCenterPositionPercent(props.gradient.position, 50, 50),
);

function degreesToActiveUnitAngle(degrees: number): Angle {
  const unit = activeAngleUnit.value;
  if (unit === 'deg') {
    return angle(wrapAngleInUnit(degrees, 'deg'), 'deg');
  }
  const converted = convertConicAngleUnit(angle(degrees, 'deg'), unit);
  return converted ?? angle(0, unit);
}

function handleDialLiveUpdate(degrees: number, gestureId: number): void {
  emit('update:angleLive', degreesToActiveUnitAngle(degrees), gestureId);
}

function handleDialCommit(degrees: number, gestureId: number): void {
  emit('commit:angleLive', degreesToActiveUnitAngle(degrees), gestureId);
}

function handleDialCancel(gestureId: number): void {
  emit('cancel:angleLive', gestureId);
}

function handleAngleNumberUpdate(nextValue: number): void {
  if (!Number.isFinite(nextValue)) {
    return;
  }
  const unit = activeAngleUnit.value;
  emit('update:angleDiscrete', angle(wrapAngleInUnit(nextValue, unit), unit));
}

function handleAngleUnitSelect(unit: AngleUnit): void {
  if (props.gradient.angle !== undefined && props.gradient.angle.unit === unit) {
    return;
  }
  emit('update:angleUnit', unit);
}
</script>

<template>
  <div class="conic-controls">
    <!-- Start Angle -->
    <div class="conic-controls__field">
      <div class="conic-controls__label-row">
        <label for="inspector-conic-angle-input" class="conic-controls__label">開始角度</label>
        <span v-if="isAngleOmitted" class="conic-controls__badge" data-testid="conic-angle-omitted">
          省略時: 0deg
        </span>
        <span v-else class="conic-controls__hint">Shift で 15° スナップ</span>
      </div>

      <AngleDial
        :model-value="effectiveAngleDegrees"
        @update:model-value="handleDialLiveUpdate"
        @commit="handleDialCommit"
        @cancel="handleDialCancel"
      />

      <div class="conic-controls__angle-input">
        <UiNumberField
          id="inspector-conic-angle-input"
          :model-value="activeAngleValue"
          :step="activeAngleStep"
          :suffix="activeAngleUnit"
          :format-options="ANGLE_FORMAT_OPTIONS"
          aria-label="開始角度"
          @update:model-value="handleAngleNumberUpdate"
        />
      </div>

      <div class="conic-controls__unit-segmented" role="group" aria-label="開始角度の単位">
        <button
          v-for="unit in CONIC_ANGLE_UNITS"
          :key="unit"
          type="button"
          class="conic-controls__unit-btn"
          :aria-pressed="activeAngleUnit === unit"
          :data-testid="`conic-angle-unit-${unit}`"
          @click="handleAngleUnitSelect(unit)"
        >
          {{ unit }}
        </button>
      </div>
    </div>

    <!-- Center Position -->
    <div class="conic-controls__field">
      <div class="conic-controls__label-row">
        <span class="conic-controls__label">中心位置</span>
        <button
          type="button"
          class="ui-button ui-button--ghost ui-button--compact conic-controls__reset-btn"
          :disabled="isAtDefaultCenter"
          data-testid="conic-center-reset"
          @click="emit('reset:position')"
        >
          <RotateCcw :size="14" class="ui-icon" aria-hidden="true" />
          <span>中央に戻す</span>
        </button>
      </div>

      <div class="conic-controls__pair-grid">
        <div class="conic-controls__axis-box">
          <label for="inspector-conic-center-x" class="conic-controls__axis-label">X</label>
          <UiNumberField
            v-if="posX.canEditPercentDirectly"
            id="inspector-conic-center-x"
            :model-value="posX.exactPercent ?? 50"
            :step="1"
            suffix="%"
            compact
            aria-label="中心 X 位置"
            @update:model-value="emit('update:positionAxisPercent', 'x', $event)"
          />
          <div v-else class="conic-controls__raw-box" data-testid="conic-center-x-raw">
            <span class="conic-controls__raw-value">{{ posX.displayText }}</span>
            <button
              v-if="posX.canExactConvertToPercent && posX.exactPercent !== null"
              type="button"
              class="ui-button ui-button--compact conic-controls__raw-action"
              data-testid="conic-center-x-convert"
              @click="emit('update:positionAxisPercent', 'x', posX.exactPercent)"
            >
              % へ換算
            </button>
            <template v-else>
              <span class="conic-controls__raw-note">
                {{
                  posX.unsupportedUnit !== null
                    ? '相対単位（自動換算不可）'
                    : '自動換算不可（値が範囲外または未確定）'
                }}
              </span>
              <button
                type="button"
                class="ui-button ui-button--compact conic-controls__raw-action"
                data-testid="conic-center-x-replace"
                @click="emit('update:positionAxisPercent', 'x', 50)"
              >
                50% に置き換え
              </button>
            </template>
          </div>
        </div>

        <div class="conic-controls__axis-box">
          <label for="inspector-conic-center-y" class="conic-controls__axis-label">Y</label>
          <UiNumberField
            v-if="posY.canEditPercentDirectly"
            id="inspector-conic-center-y"
            :model-value="posY.exactPercent ?? 50"
            :step="1"
            suffix="%"
            compact
            aria-label="中心 Y 位置"
            @update:model-value="emit('update:positionAxisPercent', 'y', $event)"
          />
          <div v-else class="conic-controls__raw-box" data-testid="conic-center-y-raw">
            <span class="conic-controls__raw-value">{{ posY.displayText }}</span>
            <button
              v-if="posY.canExactConvertToPercent && posY.exactPercent !== null"
              type="button"
              class="ui-button ui-button--compact conic-controls__raw-action"
              data-testid="conic-center-y-convert"
              @click="emit('update:positionAxisPercent', 'y', posY.exactPercent)"
            >
              % へ換算
            </button>
            <template v-else>
              <span class="conic-controls__raw-note">
                {{
                  posY.unsupportedUnit !== null
                    ? '相対単位（自動換算不可）'
                    : '自動換算不可（値が範囲外または未確定）'
                }}
              </span>
              <button
                type="button"
                class="ui-button ui-button--compact conic-controls__raw-action"
                data-testid="conic-center-y-replace"
                @click="emit('update:positionAxisPercent', 'y', 50)"
              >
                50% に置き換え
              </button>
            </template>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.conic-controls {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
  min-width: 0;
}

.conic-controls__field {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  min-width: 0;
}

.conic-controls__label-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs);
}

.conic-controls__label {
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--color-text-subtle);
}

.conic-controls__axis-label {
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--color-text-muted);
}

.conic-controls__hint {
  font-size: 0.7rem;
  color: var(--color-text-muted);
}

.conic-controls__badge {
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  background-color: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  font-family: var(--font-mono);
  font-size: 0.65rem;
  color: var(--color-text-muted);
}

.conic-controls__angle-input {
  display: flex;
}

.conic-controls__angle-input :deep(.ui-number-field) {
  width: 100%;
}

.conic-controls__unit-segmented {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-bg);
}

.conic-controls__unit-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 1.75rem;
  padding: 0 var(--space-xs);
  border: 0;
  border-radius: var(--radius-sm);
  background-color: transparent;
  color: var(--color-text-muted);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--easing-standard),
    color var(--duration-fast) var(--easing-standard);
}

.conic-controls__unit-btn[aria-pressed='true'] {
  background-color: var(--color-control);
  color: var(--color-text);
}

.conic-controls__reset-btn {
  min-height: 1.625rem;
  padding: 0 var(--space-xs);
  gap: var(--space-2xs);
  font-size: 0.7rem;
}

.conic-controls__pair-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-xs);
  min-width: 0;
}

.conic-controls__axis-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  min-width: 0;
}

.conic-controls__axis-box :deep(.ui-number-field) {
  width: 100%;
}

.conic-controls__raw-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-surface-subtle);
  min-width: 0;
}

.conic-controls__raw-value {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--color-text);
  word-break: break-all;
}

.conic-controls__raw-note {
  font-size: 0.68rem;
  color: var(--color-warning);
  line-height: 1.3;
}

.conic-controls__raw-action {
  align-self: flex-start;
  min-height: 1.625rem;
  padding: 0 var(--space-xs);
  font-size: 0.7rem;
}

@media (pointer: coarse) {
  .conic-controls__unit-btn,
  .conic-controls__reset-btn,
  .conic-controls__raw-action {
    min-height: var(--size-touch-target);
  }
}
</style>
