<script setup lang="ts">
import {
  circleRadialRadiusSize,
  ellipseRadialRadiiSize,
  isCircleRadialRadiusSize,
  isEllipseRadialRadiiSize,
  isRadialExtentSize,
  length,
  percentage,
  type LengthPercentage,
  type RadialExtent,
  type RadialGradient,
  type RadialShape,
  type RadialSize,
} from '@gradator/core';
import { RotateCcw } from '@lucide/vue';
import { computed } from 'vue';
import type {
  RadialFallbackOptions,
  RadialFallbackPrompt,
} from '../../composables/useGradientState.ts';
import { normalizeZero } from '../../lib/color-adapter.ts';
import {
  convertEllipseRadiusUnitExact,
  convertLengthToPxExact,
  createReplacementCirclePxRadius,
  formatLengthPercentageDisplay,
  isAbsoluteLengthUnit,
  isSameCenterPositionPercent,
  resolveEffectiveRadialShape,
  resolveEffectiveRadialSize,
  resolveRadialPositionAxis,
} from '../../lib/radial-geometry.ts';
import UiNumberField from '../ui/UiNumberField.vue';
import UiSelect, { type UiSelectOption } from '../ui/UiSelect.vue';

interface RadialInspectorControlsProps {
  gradient: RadialGradient;
  previewWidth: number;
  previewHeight: number;
  fallbackPrompt?: RadialFallbackPrompt | null;
}

const props = withDefaults(defineProps<RadialInspectorControlsProps>(), {
  fallbackPrompt: null,
});

const emit = defineEmits<{
  'update:shape': [shape: RadialShape, options?: RadialFallbackOptions];
  'update:extent': [extent: RadialExtent];
  'select:customSize': [options?: RadialFallbackOptions];
  'dismiss:fallbackPrompt': [];
  'update:size': [size: RadialSize];
  'update:positionAxisPercent': [axis: 'x' | 'y', percent: number];
  'reset:position': [];
}>();

const SIZE_MODE_OPTIONS: readonly UiSelectOption[] = [
  { value: 'farthest-corner', label: 'farthest-corner（最遠の角）' },
  { value: 'closest-corner', label: 'closest-corner（最近の角）' },
  { value: 'farthest-side', label: 'farthest-side（最遠の辺）' },
  { value: 'closest-side', label: 'closest-side（最近の辺）' },
  { value: 'custom', label: 'Custom（半径指定）' },
];

const effectiveShape = computed<RadialShape>(() => resolveEffectiveRadialShape(props.gradient));
const effectiveSize = computed<RadialSize>(() => resolveEffectiveRadialSize(props.gradient));
const isShapeOmitted = computed(() => props.gradient.shape === undefined);
const isSizeOmitted = computed(() => props.gradient.size === undefined);

const sizeModeValue = computed<string>(() =>
  isRadialExtentSize(effectiveSize.value) ? effectiveSize.value.extent : 'custom',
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

const circleCustomSize = computed(() =>
  isCircleRadialRadiusSize(effectiveSize.value) ? effectiveSize.value : null,
);
const circleExactPx = computed(() =>
  circleCustomSize.value ? convertLengthToPxExact(circleCustomSize.value.radius) : null,
);

const ellipseCustomSize = computed(() =>
  isEllipseRadialRadiiSize(effectiveSize.value) ? effectiveSize.value : null,
);
const ellipseXExactPx = computed(() =>
  ellipseCustomSize.value
    ? convertEllipseRadiusUnitExact(ellipseCustomSize.value.x, 'px', props.previewWidth)
    : null,
);
const ellipseXExactPct = computed(() =>
  ellipseCustomSize.value
    ? convertEllipseRadiusUnitExact(ellipseCustomSize.value.x, '%', props.previewWidth)
    : null,
);
const ellipseYExactPx = computed(() =>
  ellipseCustomSize.value
    ? convertEllipseRadiusUnitExact(ellipseCustomSize.value.y, 'px', props.previewHeight)
    : null,
);
const ellipseYExactPct = computed(() =>
  ellipseCustomSize.value
    ? convertEllipseRadiusUnitExact(ellipseCustomSize.value.y, '%', props.previewHeight)
    : null,
);

function formatReplacementSizeLabel(size: RadialSize): string {
  if (size.kind === 'extent') {
    return size.extent;
  }
  if (size.kind === 'length') {
    return formatLengthPercentageDisplay(size.radius);
  }
  return `${formatLengthPercentageDisplay(size.x)} ${formatLengthPercentageDisplay(size.y)}`;
}

function handleSizeModeChange(nextValue: string): void {
  if (nextValue === 'custom') {
    emit('select:customSize');
    return;
  }
  if (
    nextValue === 'closest-side' ||
    nextValue === 'farthest-side' ||
    nextValue === 'closest-corner' ||
    nextValue === 'farthest-corner'
  ) {
    emit('update:extent', nextValue);
  }
}

function handleCircleRadiusUpdate(nextPx: number): void {
  if (!Number.isFinite(nextPx)) {
    return;
  }
  const safeValue = normalizeZero(Math.max(0, nextPx));
  emit('update:size', circleRadialRadiusSize(length(safeValue, 'px')));
}

function handleConvertCircleRadiusToPx(): void {
  if (!circleExactPx.value) {
    return;
  }
  emit('update:size', circleRadialRadiusSize(circleExactPx.value));
}

function handleReplaceCircleRadiusWithPx(): void {
  emit(
    'update:size',
    circleRadialRadiusSize(
      createReplacementCirclePxRadius(props.previewWidth, props.previewHeight),
    ),
  );
}

function emitEllipseAxisUpdate(axis: 'x' | 'y', nextValue: LengthPercentage): void {
  const current = ellipseCustomSize.value;
  if (!current) {
    return;
  }
  if (axis === 'x') {
    emit('update:size', ellipseRadialRadiiSize(nextValue, current.y));
  } else {
    emit('update:size', ellipseRadialRadiiSize(current.x, nextValue));
  }
}

function handleEllipseNumberUpdate(axis: 'x' | 'y', value: number): void {
  const current = ellipseCustomSize.value;
  if (!current || !Number.isFinite(value)) {
    return;
  }
  const axisVal = axis === 'x' ? current.x : current.y;
  const safeValue = normalizeZero(Math.max(0, value));
  if (axisVal.unit === '%') {
    emitEllipseAxisUpdate(axis, percentage(safeValue));
  } else if (axisVal.unit === 'px') {
    emitEllipseAxisUpdate(axis, length(safeValue, 'px'));
  }
}

function handleEllipseUnitToggle(axis: 'x' | 'y', nextUnit: '%' | 'px'): void {
  const current = ellipseCustomSize.value;
  if (!current) {
    return;
  }
  const axisVal = axis === 'x' ? current.x : current.y;
  if (axisVal.unit === nextUnit) {
    return;
  }
  const axisSize = axis === 'x' ? props.previewWidth : props.previewHeight;
  const converted = convertEllipseRadiusUnitExact(axisVal, nextUnit, axisSize);
  if (converted !== null) {
    emitEllipseAxisUpdate(axis, converted);
  }
}

function handleReplaceEllipseAxisWithPercent(axis: 'x' | 'y'): void {
  emitEllipseAxisUpdate(axis, percentage(50));
}
</script>

<template>
  <div class="radial-controls">
    <!-- Shape -->
    <div class="radial-controls__field">
      <div class="radial-controls__label-row">
        <span class="radial-controls__label">形状</span>
        <span
          v-if="isShapeOmitted"
          class="radial-controls__badge"
          data-testid="radial-shape-omitted"
        >
          省略時: {{ effectiveShape }}
        </span>
      </div>
      <div class="radial-controls__segmented" role="group" aria-label="Radial 形状">
        <button
          type="button"
          class="radial-controls__seg-btn"
          :aria-pressed="effectiveShape === 'ellipse'"
          data-testid="radial-shape-ellipse"
          @click="emit('update:shape', 'ellipse')"
        >
          Ellipse
        </button>
        <button
          type="button"
          class="radial-controls__seg-btn"
          :aria-pressed="effectiveShape === 'circle'"
          data-testid="radial-shape-circle"
          @click="emit('update:shape', 'circle')"
        >
          Circle
        </button>
      </div>

      <div
        v-if="fallbackPrompt?.kind === 'shape-to-circle'"
        class="radial-controls__fallback-notice"
        role="status"
        data-testid="radial-shape-fallback-notice"
      >
        <p class="radial-controls__fallback-text">
          自動換算できない単位または範囲外の半径を含むため、そのまま
          {{ fallbackPrompt.targetShape === 'circle' ? 'Circle' : 'Ellipse' }}
          へ変換できません。現在の半径を保持しています。
        </p>
        <div class="radial-controls__fallback-actions">
          <button
            type="button"
            class="ui-button ui-button--compact radial-controls__raw-action"
            data-testid="radial-shape-fallback-confirm"
            @click="
              emit('update:shape', fallbackPrompt.targetShape, { allowFallbackReplace: true })
            "
          >
            {{ formatReplacementSizeLabel(fallbackPrompt.replacementSize) }} に置き換えて
            {{ fallbackPrompt.targetShape === 'circle' ? 'Circle' : 'Ellipse' }} へ切替
          </button>
          <button
            type="button"
            class="ui-button ui-button--ghost ui-button--compact radial-controls__raw-action"
            data-testid="radial-shape-fallback-cancel"
            @click="emit('dismiss:fallbackPrompt')"
          >
            キャンセル
          </button>
        </div>
      </div>
    </div>

    <!-- Center Position -->
    <div class="radial-controls__field">
      <div class="radial-controls__label-row">
        <span class="radial-controls__label">中心位置</span>
        <button
          type="button"
          class="ui-button ui-button--ghost ui-button--compact radial-controls__reset-btn"
          :disabled="isAtDefaultCenter"
          data-testid="radial-center-reset"
          @click="emit('reset:position')"
        >
          <RotateCcw :size="14" class="ui-icon" aria-hidden="true" />
          <span>中央に戻す</span>
        </button>
      </div>

      <div class="radial-controls__pair-grid">
        <div class="radial-controls__axis-box">
          <label for="inspector-radial-center-x" class="radial-controls__axis-label">X</label>
          <UiNumberField
            v-if="posX.canEditPercentDirectly"
            id="inspector-radial-center-x"
            :model-value="posX.exactPercent ?? 50"
            :step="1"
            suffix="%"
            compact
            aria-label="中心 X 位置"
            @update:model-value="emit('update:positionAxisPercent', 'x', $event)"
          />
          <div v-else class="radial-controls__raw-box" data-testid="radial-center-x-raw">
            <span class="radial-controls__raw-value">{{ posX.displayText }}</span>
            <button
              v-if="posX.canExactConvertToPercent && posX.exactPercent !== null"
              type="button"
              class="ui-button ui-button--compact radial-controls__raw-action"
              data-testid="radial-center-x-convert"
              @click="emit('update:positionAxisPercent', 'x', posX.exactPercent)"
            >
              % へ換算
            </button>
            <template v-else>
              <span class="radial-controls__raw-note">
                {{
                  posX.unsupportedUnit !== null
                    ? '相対単位（自動換算不可）'
                    : '自動換算不可（値が範囲外または未確定）'
                }}
              </span>
              <button
                type="button"
                class="ui-button ui-button--compact radial-controls__raw-action"
                data-testid="radial-center-x-replace"
                @click="emit('update:positionAxisPercent', 'x', 50)"
              >
                50% に置き換え
              </button>
            </template>
          </div>
        </div>

        <div class="radial-controls__axis-box">
          <label for="inspector-radial-center-y" class="radial-controls__axis-label">Y</label>
          <UiNumberField
            v-if="posY.canEditPercentDirectly"
            id="inspector-radial-center-y"
            :model-value="posY.exactPercent ?? 50"
            :step="1"
            suffix="%"
            compact
            aria-label="中心 Y 位置"
            @update:model-value="emit('update:positionAxisPercent', 'y', $event)"
          />
          <div v-else class="radial-controls__raw-box" data-testid="radial-center-y-raw">
            <span class="radial-controls__raw-value">{{ posY.displayText }}</span>
            <button
              v-if="posY.canExactConvertToPercent && posY.exactPercent !== null"
              type="button"
              class="ui-button ui-button--compact radial-controls__raw-action"
              data-testid="radial-center-y-convert"
              @click="emit('update:positionAxisPercent', 'y', posY.exactPercent)"
            >
              % へ換算
            </button>
            <template v-else>
              <span class="radial-controls__raw-note">
                {{
                  posY.unsupportedUnit !== null
                    ? '相対単位（自動換算不可）'
                    : '自動換算不可（値が範囲外または未確定）'
                }}
              </span>
              <button
                type="button"
                class="ui-button ui-button--compact radial-controls__raw-action"
                data-testid="radial-center-y-replace"
                @click="emit('update:positionAxisPercent', 'y', 50)"
              >
                50% に置き換え
              </button>
            </template>
          </div>
        </div>
      </div>
    </div>

    <!-- Size / Extent -->
    <div class="radial-controls__field">
      <div class="radial-controls__label-row">
        <label for="inspector-radial-size-select" class="radial-controls__label"
          >サイズ / Extent</label
        >
        <span v-if="isSizeOmitted" class="radial-controls__badge" data-testid="radial-size-omitted">
          省略時: farthest-corner
        </span>
      </div>

      <UiSelect
        id="inspector-radial-size-select"
        :model-value="sizeModeValue"
        :options="SIZE_MODE_OPTIONS"
        aria-label="Radial サイズ方式"
        @update:model-value="handleSizeModeChange"
      />

      <div
        v-if="fallbackPrompt?.kind === 'extent-to-custom'"
        class="radial-controls__fallback-notice"
        role="status"
        data-testid="radial-custom-fallback-notice"
      >
        <p class="radial-controls__fallback-text">
          <template v-if="fallbackPrompt.unsupportedUnits.length > 0">
            相対単位（{{
              fallbackPrompt.unsupportedUnits.join(', ')
            }}）を含むため現在の実効半径を算出できません。元の Extent を保持しています。
          </template>
          <template v-else>
            現在の設定では実効半径を算出できないため、そのまま Custom へ変換できません。元の Extent
            を保持しています。
          </template>
        </p>
        <div class="radial-controls__fallback-actions">
          <button
            type="button"
            class="ui-button ui-button--compact radial-controls__raw-action"
            data-testid="radial-custom-fallback-confirm"
            @click="emit('select:customSize', { allowFallbackReplace: true })"
          >
            {{ formatReplacementSizeLabel(fallbackPrompt.replacementSize) }} で Custom へ置き換え
          </button>
          <button
            type="button"
            class="ui-button ui-button--ghost ui-button--compact radial-controls__raw-action"
            data-testid="radial-custom-fallback-cancel"
            @click="emit('dismiss:fallbackPrompt')"
          >
            キャンセル
          </button>
        </div>
      </div>

      <!-- Custom Circle Radius -->
      <div
        v-if="circleCustomSize"
        class="radial-controls__custom-group"
        data-testid="radial-custom-circle"
      >
        <div class="radial-controls__label-row">
          <label for="inspector-radial-circle-radius" class="radial-controls__axis-label"
            >半径</label
          >
          <span class="radial-controls__hint">Circle は長さ単位のみ（% 不可）</span>
        </div>

        <UiNumberField
          v-if="circleCustomSize.radius.unit === 'px'"
          id="inspector-radial-circle-radius"
          :model-value="circleCustomSize.radius.value"
          :min="0"
          :step="1"
          suffix="px"
          compact
          aria-label="円の半径"
          @update:model-value="handleCircleRadiusUpdate"
        />
        <div v-else class="radial-controls__raw-box" data-testid="radial-circle-radius-raw">
          <span class="radial-controls__raw-value">
            {{ formatLengthPercentageDisplay(circleCustomSize.radius) }}
          </span>
          <button
            v-if="circleExactPx !== null"
            type="button"
            class="ui-button ui-button--compact radial-controls__raw-action"
            data-testid="radial-circle-radius-convert"
            @click="handleConvertCircleRadiusToPx"
          >
            px へ換算
          </button>
          <template v-else>
            <span class="radial-controls__raw-note">
              {{
                isAbsoluteLengthUnit(circleCustomSize.radius.unit)
                  ? '自動換算不可（値が範囲外・そのまま保持中）'
                  : '相対単位（自動換算不可・そのまま保持中）'
              }}
            </span>
            <button
              type="button"
              class="ui-button ui-button--compact radial-controls__raw-action"
              data-testid="radial-circle-radius-replace"
              @click="handleReplaceCircleRadiusWithPx"
            >
              px 値に置き換え
            </button>
          </template>
        </div>
      </div>

      <!-- Custom Ellipse X / Y Radii -->
      <div
        v-else-if="ellipseCustomSize"
        class="radial-controls__custom-group"
        data-testid="radial-custom-ellipse"
      >
        <!-- X Radius -->
        <div class="radial-controls__axis-box">
          <div class="radial-controls__label-row">
            <label for="inspector-radial-radius-x" class="radial-controls__axis-label"
              >X 半径</label
            >
            <div
              v-if="ellipseCustomSize.x.unit === '%' || ellipseCustomSize.x.unit === 'px'"
              class="radial-controls__unit-toggle"
              role="group"
              aria-label="X 半径の単位"
            >
              <button
                type="button"
                class="radial-controls__unit-btn"
                :aria-pressed="ellipseCustomSize.x.unit === '%'"
                data-testid="radial-radius-x-unit-percent"
                @click="handleEllipseUnitToggle('x', '%')"
              >
                %
              </button>
              <button
                type="button"
                class="radial-controls__unit-btn"
                :aria-pressed="ellipseCustomSize.x.unit === 'px'"
                data-testid="radial-radius-x-unit-px"
                @click="handleEllipseUnitToggle('x', 'px')"
              >
                px
              </button>
            </div>
          </div>

          <UiNumberField
            v-if="ellipseCustomSize.x.unit === '%' || ellipseCustomSize.x.unit === 'px'"
            id="inspector-radial-radius-x"
            :model-value="ellipseCustomSize.x.value"
            :min="0"
            :step="1"
            :suffix="ellipseCustomSize.x.unit"
            compact
            aria-label="X 半径"
            @update:model-value="handleEllipseNumberUpdate('x', $event)"
          />
          <div v-else class="radial-controls__raw-box" data-testid="radial-radius-x-raw">
            <span class="radial-controls__raw-value">
              {{ formatLengthPercentageDisplay(ellipseCustomSize.x) }}
            </span>
            <div
              v-if="ellipseXExactPct !== null || ellipseXExactPx !== null"
              class="radial-controls__raw-actions"
            >
              <button
                v-if="ellipseXExactPct !== null"
                type="button"
                class="ui-button ui-button--compact radial-controls__raw-action"
                data-testid="radial-radius-x-convert-percent"
                @click="emitEllipseAxisUpdate('x', ellipseXExactPct)"
              >
                % へ換算
              </button>
              <button
                v-if="ellipseXExactPx !== null"
                type="button"
                class="ui-button ui-button--compact radial-controls__raw-action"
                data-testid="radial-radius-x-convert-px"
                @click="emitEllipseAxisUpdate('x', ellipseXExactPx)"
              >
                px へ換算
              </button>
            </div>
            <template v-else>
              <span class="radial-controls__raw-note">
                {{
                  isAbsoluteLengthUnit(ellipseCustomSize.x.unit)
                    ? '自動換算不可（値が範囲外または未確定）'
                    : '相対単位（自動換算不可）'
                }}
              </span>
              <button
                type="button"
                class="ui-button ui-button--compact radial-controls__raw-action"
                data-testid="radial-radius-x-replace"
                @click="handleReplaceEllipseAxisWithPercent('x')"
              >
                50% に置き換え
              </button>
            </template>
          </div>
        </div>

        <!-- Y Radius -->
        <div class="radial-controls__axis-box">
          <div class="radial-controls__label-row">
            <label for="inspector-radial-radius-y" class="radial-controls__axis-label"
              >Y 半径</label
            >
            <div
              v-if="ellipseCustomSize.y.unit === '%' || ellipseCustomSize.y.unit === 'px'"
              class="radial-controls__unit-toggle"
              role="group"
              aria-label="Y 半径の単位"
            >
              <button
                type="button"
                class="radial-controls__unit-btn"
                :aria-pressed="ellipseCustomSize.y.unit === '%'"
                data-testid="radial-radius-y-unit-percent"
                @click="handleEllipseUnitToggle('y', '%')"
              >
                %
              </button>
              <button
                type="button"
                class="radial-controls__unit-btn"
                :aria-pressed="ellipseCustomSize.y.unit === 'px'"
                data-testid="radial-radius-y-unit-px"
                @click="handleEllipseUnitToggle('y', 'px')"
              >
                px
              </button>
            </div>
          </div>

          <UiNumberField
            v-if="ellipseCustomSize.y.unit === '%' || ellipseCustomSize.y.unit === 'px'"
            id="inspector-radial-radius-y"
            :model-value="ellipseCustomSize.y.value"
            :min="0"
            :step="1"
            :suffix="ellipseCustomSize.y.unit"
            compact
            aria-label="Y 半径"
            @update:model-value="handleEllipseNumberUpdate('y', $event)"
          />
          <div v-else class="radial-controls__raw-box" data-testid="radial-radius-y-raw">
            <span class="radial-controls__raw-value">
              {{ formatLengthPercentageDisplay(ellipseCustomSize.y) }}
            </span>
            <div
              v-if="ellipseYExactPct !== null || ellipseYExactPx !== null"
              class="radial-controls__raw-actions"
            >
              <button
                v-if="ellipseYExactPct !== null"
                type="button"
                class="ui-button ui-button--compact radial-controls__raw-action"
                data-testid="radial-radius-y-convert-percent"
                @click="emitEllipseAxisUpdate('y', ellipseYExactPct)"
              >
                % へ換算
              </button>
              <button
                v-if="ellipseYExactPx !== null"
                type="button"
                class="ui-button ui-button--compact radial-controls__raw-action"
                data-testid="radial-radius-y-convert-px"
                @click="emitEllipseAxisUpdate('y', ellipseYExactPx)"
              >
                px へ換算
              </button>
            </div>
            <template v-else>
              <span class="radial-controls__raw-note">
                {{
                  isAbsoluteLengthUnit(ellipseCustomSize.y.unit)
                    ? '自動換算不可（値が範囲外または未確定）'
                    : '相対単位（自動換算不可）'
                }}
              </span>
              <button
                type="button"
                class="ui-button ui-button--compact radial-controls__raw-action"
                data-testid="radial-radius-y-replace"
                @click="handleReplaceEllipseAxisWithPercent('y')"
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
.radial-controls {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
  min-width: 0;
}

.radial-controls__field {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  min-width: 0;
}

.radial-controls__label-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs);
}

.radial-controls__label {
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--color-text-subtle);
}

.radial-controls__axis-label {
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--color-text-muted);
}

.radial-controls__hint {
  font-size: 0.7rem;
  color: var(--color-text-muted);
}

.radial-controls__badge {
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  background-color: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  font-family: var(--font-mono);
  font-size: 0.65rem;
  color: var(--color-text-muted);
}

.radial-controls__segmented {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-bg);
}

.radial-controls__seg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--size-control-sm);
  padding: 0 var(--space-sm);
  border: 0;
  border-radius: var(--radius-sm);
  background-color: transparent;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--easing-standard),
    color var(--duration-fast) var(--easing-standard);
}

.radial-controls__seg-btn[aria-pressed='true'] {
  background-color: var(--color-control);
  color: var(--color-text);
}

.radial-controls__reset-btn {
  min-height: 1.625rem;
  padding: 0 var(--space-xs);
  gap: var(--space-2xs);
  font-size: 0.7rem;
}

.radial-controls__pair-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-xs);
  min-width: 0;
}

.radial-controls__axis-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  min-width: 0;
}

.radial-controls__axis-box :deep(.ui-number-field),
.radial-controls__custom-group :deep(.ui-number-field) {
  width: 100%;
}

.radial-controls__custom-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  padding-top: var(--space-xs);
  min-width: 0;
}

.radial-controls__unit-toggle {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
}

.radial-controls__unit-btn {
  min-width: 1.875rem;
  min-height: 1.5rem;
  padding: 0 var(--space-xs);
  border: 0;
  border-radius: var(--radius-xs);
  background-color: transparent;
  color: var(--color-text-muted);
  font-family: var(--font-mono);
  font-size: 0.7rem;
  font-weight: 600;
  cursor: pointer;
}

.radial-controls__unit-btn[aria-pressed='true'] {
  background-color: var(--color-control);
  color: var(--color-text);
}

.radial-controls__fallback-notice {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--color-warning);
  border-radius: var(--radius-sm);
  background-color: var(--color-surface-subtle);
  min-width: 0;
}

.radial-controls__fallback-text {
  margin: 0;
  font-size: 0.7rem;
  color: var(--color-warning);
  line-height: 1.4;
}

.radial-controls__fallback-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
}

.radial-controls__raw-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-surface-subtle);
  min-width: 0;
}

.radial-controls__raw-value {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--color-text);
  word-break: break-all;
}

.radial-controls__raw-note {
  font-size: 0.68rem;
  color: var(--color-warning);
  line-height: 1.3;
}

.radial-controls__raw-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2xs);
}

.radial-controls__raw-action {
  align-self: flex-start;
  min-height: 1.625rem;
  padding: 0 var(--space-xs);
  font-size: 0.7rem;
}

@media (pointer: coarse) {
  .radial-controls__seg-btn,
  .radial-controls__reset-btn,
  .radial-controls__raw-action {
    min-height: var(--size-touch-target);
  }

  .radial-controls__unit-btn {
    min-height: var(--size-touch-target);
    min-width: var(--size-touch-target);
  }
}
</style>
