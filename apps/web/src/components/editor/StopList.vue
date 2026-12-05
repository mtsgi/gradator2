<script setup lang="ts">
import {
  isAnglePercentage,
  type AnglePercentage,
  type ColorStop,
  type GradientKind,
  type GradientStop,
} from '@gradator/core';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from '@lucide/vue';
import { colorToHex, formatColorCss } from '../../lib/color-adapter.ts';
import {
  CONIC_STOP_UNITS,
  createConicPosition,
  getConicInputStep,
  isConicPositionInRange,
  type ConicStopUnit,
} from '../../lib/conic-geometry.ts';
import { canReorderStopWithNeighbor, getStopPercent } from '../../lib/stop-helpers.ts';
import UiNumberField from '../ui/UiNumberField.vue';
import UiSelect, { type UiSelectOption } from '../ui/UiSelect.vue';

interface StopListProps {
  kind?: GradientKind;
  allStops: readonly GradientStop[];
  colorStops: readonly ColorStop[];
  selectedStopId: string | null;
  canRemoveStop: boolean;
}

const props = withDefaults(defineProps<StopListProps>(), {
  kind: 'linear',
});

const emit = defineEmits<{
  'select:stop': [stopId: string];
  'edit:stopColor': [stopId: string];
  'update:stopPosition': [stopId: string, percent: number];
  'update:stopPositionValue': [stopId: string, position: AnglePercentage];
  'update:stopUnit': [stopId: string, unit: ConicStopUnit];
  'add:stop': [];
  'duplicate:stop': [stopId: string];
  'remove:stop': [stopId: string];
  'reorder:stop': [stopId: string, direction: 'prev' | 'next'];
}>();

const CONIC_UNIT_OPTIONS: readonly UiSelectOption[] = CONIC_STOP_UNITS.map((unit) => ({
  value: unit,
  label: unit,
}));

const CONIC_NUMBER_FORMAT_OPTIONS: Intl.NumberFormatOptions = {
  maximumFractionDigits: 4,
};

function getPositionValue(stop: ColorStop): number {
  return getStopPercent(stop) ?? 0;
}

function isEditablePercentStop(stop: ColorStop): boolean {
  return getStopPercent(stop) !== null;
}

function getConicStopPosition(stop: ColorStop): AnglePercentage | null {
  if (props.kind !== 'conic' || stop.position === undefined || !isAnglePercentage(stop.position)) {
    return null;
  }
  return stop.position;
}

function isOutOfRangeConicStop(stop: ColorStop): boolean {
  const pos = getConicStopPosition(stop);
  return pos !== null && !isConicPositionInRange(pos);
}

function handleConicPositionNumberUpdate(stop: ColorStop, nextValue: number): void {
  const pos = getConicStopPosition(stop);
  if (pos === null || !Number.isFinite(nextValue)) {
    return;
  }
  emit('update:stopPositionValue', stop.id, createConicPosition(nextValue, pos.unit));
}

function handleConicUnitChange(stopId: string, nextUnit: string): void {
  if (
    nextUnit === '%' ||
    nextUnit === 'deg' ||
    nextUnit === 'rad' ||
    nextUnit === 'grad' ||
    nextUnit === 'turn'
  ) {
    emit('update:stopUnit', stopId, nextUnit);
  }
}

function canMovePrev(stopId: string): boolean {
  return canReorderStopWithNeighbor(props.allStops, stopId, 'prev', props.kind);
}

function canMoveNext(stopId: string): boolean {
  return canReorderStopWithNeighbor(props.allStops, stopId, 'next', props.kind);
}
</script>

<template>
  <section class="stop-list" aria-label="Color stops 一覧">
    <div class="stop-list__header">
      <h2 class="stop-list__title">Color stops ({{ colorStops.length }})</h2>
      <button
        type="button"
        class="ui-button ui-button--compact"
        data-testid="stop-list-add"
        @click="emit('add:stop')"
      >
        <Plus :size="16" class="ui-icon" aria-hidden="true" />
        <span>追加</span>
      </button>
    </div>

    <ul class="stop-list__items">
      <li
        v-for="(stop, index) in colorStops"
        :key="stop.id"
        class="stop-list__item"
        :class="{ 'stop-list__item--selected': stop.id === selectedStopId }"
        :data-selected="stop.id === selectedStopId ? 'true' : 'false'"
        :data-out-of-range="isOutOfRangeConicStop(stop) ? 'true' : 'false'"
        :data-testid="`stop-item-${stop.id}`"
        @click="emit('select:stop', stop.id)"
      >
        <div class="stop-list__row-main">
          <button
            type="button"
            class="stop-list__swatch-btn"
            :aria-label="`ストップ ${index + 1}（${colorToHex(stop.color)}）を選択して色を編集`"
            :aria-pressed="stop.id === selectedStopId"
            :data-testid="`stop-swatch-${stop.id}`"
            @click.stop="emit('edit:stopColor', stop.id)"
          >
            <span class="stop-list__swatch checkerboard-bg" aria-hidden="true">
              <span
                class="stop-list__swatch-fill"
                :style="{ backgroundColor: formatColorCss(stop.color) }"
              />
            </span>
          </button>

          <button
            type="button"
            class="stop-list__meta-btn"
            :aria-label="`ストップ ${index + 1} を選択`"
            @click.stop="emit('select:stop', stop.id)"
          >
            <span class="stop-list__hex">{{ colorToHex(stop.color) }}</span>
            <span class="stop-list__meta-sub">
              <span class="stop-list__space">{{ stop.color.space }}</span>
              <span
                v-if="isOutOfRangeConicStop(stop)"
                class="stop-list__oor-badge"
                :data-testid="`stop-out-of-range-badge-${stop.id}`"
              >
                範囲外
              </span>
            </span>
          </button>

          <div v-if="kind !== 'conic'" class="stop-list__position" @click.stop>
            <UiNumberField
              v-if="isEditablePercentStop(stop)"
              :model-value="getPositionValue(stop)"
              :min="0"
              :max="100"
              :step="1"
              suffix="%"
              compact
              :aria-label="`ストップ ${index + 1} の位置`"
              @update:model-value="emit('update:stopPosition', stop.id, $event)"
            />
            <span v-else class="stop-list__raw-pos">
              {{ stop.position ? `${stop.position.value}${stop.position.unit}` : 'auto' }}
            </span>
          </div>

          <span v-else-if="!getConicStopPosition(stop)" class="stop-list__raw-pos">
            {{ stop.position ? `${stop.position.value}${stop.position.unit}` : 'auto' }}
          </span>
        </div>

        <div
          v-if="kind === 'conic' && getConicStopPosition(stop)"
          class="stop-list__conic-pos-row"
          @click.stop
        >
          <div class="stop-list__conic-pos-field">
            <UiNumberField
              :model-value="getConicStopPosition(stop)!.value"
              :step="getConicInputStep(getConicStopPosition(stop)!.unit)"
              :format-options="CONIC_NUMBER_FORMAT_OPTIONS"
              compact
              :aria-label="`ストップ ${index + 1} の位置`"
              @update:model-value="handleConicPositionNumberUpdate(stop, $event)"
            />
          </div>
          <div class="stop-list__conic-unit-select">
            <UiSelect
              :model-value="getConicStopPosition(stop)!.unit"
              :options="CONIC_UNIT_OPTIONS"
              compact
              :aria-label="`ストップ ${index + 1} の位置単位`"
              :trigger-test-id="`stop-unit-select-${stop.id}`"
              @update:model-value="handleConicUnitChange(stop.id, $event)"
            />
          </div>
        </div>

        <div class="stop-list__row-actions" @click.stop>
          <div class="stop-list__order-group">
            <button
              type="button"
              class="ui-button ui-button--ghost ui-button--compact stop-list__action-btn stop-list__icon-btn"
              :disabled="!canMovePrev(stop.id)"
              :aria-label="`ストップ ${index + 1} を同一位置の前へ移動`"
              title="同一位置の前へ移動"
              :data-testid="`stop-move-prev-${stop.id}`"
              @click="emit('reorder:stop', stop.id, 'prev')"
            >
              <ArrowUp :size="16" class="ui-icon" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="ui-button ui-button--ghost ui-button--compact stop-list__action-btn stop-list__icon-btn"
              :disabled="!canMoveNext(stop.id)"
              :aria-label="`ストップ ${index + 1} を同一位置の後ろへ移動`"
              title="同一位置の後ろへ移動"
              :data-testid="`stop-move-next-${stop.id}`"
              @click="emit('reorder:stop', stop.id, 'next')"
            >
              <ArrowDown :size="16" class="ui-icon" aria-hidden="true" />
            </button>
          </div>

          <div class="stop-list__edit-group">
            <button
              type="button"
              class="ui-button ui-button--ghost ui-button--compact stop-list__action-btn"
              :aria-label="`ストップ ${index + 1} を複製`"
              title="複製"
              :data-testid="`stop-duplicate-${stop.id}`"
              @click="emit('duplicate:stop', stop.id)"
            >
              <Copy :size="15" class="ui-icon" aria-hidden="true" />
              <span>複製</span>
            </button>
            <button
              type="button"
              class="ui-button ui-button--ghost ui-button--danger ui-button--compact stop-list__action-btn"
              :disabled="!canRemoveStop"
              :aria-label="`ストップ ${index + 1} を削除`"
              title="削除"
              :data-testid="`stop-remove-${stop.id}`"
              @click="emit('remove:stop', stop.id)"
            >
              <Trash2 :size="15" class="ui-icon" aria-hidden="true" />
              <span>削除</span>
            </button>
          </div>
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.stop-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  min-width: 0;
}

.stop-list__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
}

.stop-list__title {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--color-text-muted);
}

.stop-list__items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}

.stop-list__item {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-subtle);
  min-width: 0;
  transition:
    border-color var(--duration-fast) var(--easing-standard),
    background-color var(--duration-fast) var(--easing-standard);
}

.stop-list__item--selected {
  border-color: var(--color-accent);
  background-color: rgb(129 140 248 / 0.08);
}

.stop-list__row-main {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  min-width: 0;
}

.stop-list__swatch-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
  cursor: pointer;
  flex-shrink: 0;
}

.stop-list__swatch {
  position: relative;
  display: block;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: 2px;
  overflow: hidden;
}

.stop-list__swatch-fill {
  position: absolute;
  inset: 0;
}

.stop-list__meta-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  flex: 1 1 auto;
  min-width: 0;
  padding: 2px var(--space-2xs);
  border: 0;
  border-radius: var(--radius-xs);
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.stop-list__hex {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text);
  line-height: 1.2;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stop-list__meta-sub {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  flex-wrap: wrap;
}

.stop-list__space {
  font-size: 0.65rem;
  color: var(--color-text-muted);
  text-transform: uppercase;
  line-height: 1.2;
}

.stop-list__oor-badge {
  padding: 1px 5px;
  border-radius: var(--radius-xs);
  background-color: var(--color-warning-subtle);
  color: var(--color-warning);
  font-size: 0.65rem;
  font-weight: 600;
  line-height: 1.2;
}

.stop-list__position {
  width: 7.25rem;
  flex-shrink: 0;
}

.stop-list__position :deep(.ui-number-field) {
  width: 100%;
}

.stop-list__conic-pos-row {
  display: flex;
  align-items: stretch;
  gap: var(--space-xs);
  min-width: 0;
}

.stop-list__conic-pos-field {
  flex: 1 1 auto;
  min-width: 0;
}

.stop-list__conic-pos-field :deep(.ui-number-field) {
  width: 100%;
}

.stop-list__conic-unit-select {
  width: 5.25rem;
  flex-shrink: 0;
}

.stop-list__raw-pos {
  display: block;
  text-align: right;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.stop-list__row-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs);
  padding-top: 2px;
  border-top: 1px solid rgb(59 63 73 / 0.55);
}

.stop-list__order-group,
.stop-list__edit-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.stop-list__action-btn {
  min-height: 1.75rem;
  padding: 0 var(--space-xs);
  gap: var(--space-2xs);
  font-size: 0.7rem;
}

.stop-list__icon-btn {
  min-width: 1.75rem;
  padding: 0;
}

@media (pointer: coarse) {
  .stop-list__swatch-btn {
    min-width: var(--size-touch-target);
    min-height: var(--size-touch-target);
  }

  .stop-list__position {
    width: 8.5rem;
  }

  .stop-list__conic-unit-select {
    width: 5.75rem;
  }

  .stop-list__action-btn {
    min-height: var(--size-touch-target);
    min-width: var(--size-touch-target);
    padding: 0 var(--space-sm);
  }

  .stop-list__icon-btn {
    padding: 0;
  }
}
</style>
