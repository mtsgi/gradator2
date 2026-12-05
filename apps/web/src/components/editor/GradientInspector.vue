<script setup lang="ts">
import type {
  Angle,
  AngleUnit,
  ConicGradient,
  GradientKind,
  RadialExtent,
  RadialGradient,
  RadialShape,
  RadialSize,
} from '@gradator/core';
import type {
  RadialFallbackOptions,
  RadialFallbackPrompt,
} from '../../composables/useGradientState.ts';
import UiNumberField from '../ui/UiNumberField.vue';
import UiSwitch from '../ui/UiSwitch.vue';
import AngleDial from './AngleDial.vue';
import ConicInspectorControls from './ConicInspectorControls.vue';
import RadialInspectorControls from './RadialInspectorControls.vue';

interface GradientInspectorProps {
  kind: GradientKind;
  angleDegrees: number;
  radialGradient: RadialGradient | null;
  conicGradient?: ConicGradient | null;
  radialFallbackPrompt?: RadialFallbackPrompt | null;
  previewWidth: number;
  previewHeight: number;
  repeating: boolean;
}

withDefaults(defineProps<GradientInspectorProps>(), {
  conicGradient: null,
  radialFallbackPrompt: null,
});

const emit = defineEmits<{
  'update:angleLive': [degrees: number, gestureId: number];
  'commit:angleLive': [degrees: number, gestureId: number];
  'cancel:angleLive': [gestureId: number];
  'update:angleDiscrete': [degrees: number];
  'update:radialShape': [shape: RadialShape, options?: RadialFallbackOptions];
  'update:radialExtent': [extent: RadialExtent];
  'select:radialCustomSize': [options?: RadialFallbackOptions];
  'dismiss:radialFallbackPrompt': [];
  'update:radialSize': [size: RadialSize];
  'update:radialPositionAxisPercent': [axis: 'x' | 'y', percent: number];
  'reset:radialPosition': [];
  'update:conicAngleLive': [nextAngle: Angle, gestureId: number];
  'commit:conicAngleLive': [nextAngle: Angle, gestureId: number];
  'cancel:conicAngleLive': [gestureId: number];
  'update:conicAngleDiscrete': [nextAngle: Angle];
  'update:conicAngleUnit': [unit: AngleUnit];
  'update:conicPositionAxisPercent': [axis: 'x' | 'y', percent: number];
  'reset:conicPosition': [];
  'update:repeating': [repeating: boolean];
}>();
</script>

<template>
  <section class="inspector-section" aria-label="Gradient 設定">
    <h2 class="inspector-section__title">Gradient</h2>

    <div class="gradient-inspector__body">
      <div v-if="kind === 'linear'" class="gradient-inspector__field">
        <div class="gradient-inspector__label-row">
          <label for="inspector-angle-input" class="gradient-inspector__label">角度</label>
          <span class="gradient-inspector__hint">Shift で 15° スナップ</span>
        </div>

        <AngleDial
          :model-value="angleDegrees"
          @update:model-value="(deg, gid) => emit('update:angleLive', deg, gid)"
          @commit="(deg, gid) => emit('commit:angleLive', deg, gid)"
          @cancel="(gid) => emit('cancel:angleLive', gid)"
        />

        <div class="gradient-inspector__angle-input">
          <UiNumberField
            id="inspector-angle-input"
            :model-value="angleDegrees"
            :step="1"
            suffix="deg"
            aria-label="グラデーション角度"
            @update:model-value="emit('update:angleDiscrete', $event)"
          />
        </div>
      </div>

      <RadialInspectorControls
        v-else-if="kind === 'radial' && radialGradient"
        :gradient="radialGradient"
        :fallback-prompt="radialFallbackPrompt"
        :preview-width="previewWidth"
        :preview-height="previewHeight"
        @update:shape="(shape, opts) => emit('update:radialShape', shape, opts)"
        @update:extent="emit('update:radialExtent', $event)"
        @select:custom-size="(opts) => emit('select:radialCustomSize', opts)"
        @dismiss:fallback-prompt="emit('dismiss:radialFallbackPrompt')"
        @update:size="emit('update:radialSize', $event)"
        @update:position-axis-percent="
          (axis, pct) => emit('update:radialPositionAxisPercent', axis, pct)
        "
        @reset:position="emit('reset:radialPosition')"
      />

      <ConicInspectorControls
        v-else-if="kind === 'conic' && conicGradient"
        :gradient="conicGradient"
        :preview-width="previewWidth"
        :preview-height="previewHeight"
        @update:angle-live="(a, gid) => emit('update:conicAngleLive', a, gid)"
        @commit:angle-live="(a, gid) => emit('commit:conicAngleLive', a, gid)"
        @cancel:angle-live="(gid) => emit('cancel:conicAngleLive', gid)"
        @update:angle-discrete="emit('update:conicAngleDiscrete', $event)"
        @update:angle-unit="emit('update:conicAngleUnit', $event)"
        @update:position-axis-percent="
          (axis, pct) => emit('update:conicPositionAxisPercent', axis, pct)
        "
        @reset:position="emit('reset:conicPosition')"
      />

      <div class="gradient-inspector__repeating">
        <UiSwitch
          id="inspector-repeating-switch"
          :model-value="repeating"
          label="Repeating を有効にする"
          @update:model-value="emit('update:repeating', $event)"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.inspector-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.inspector-section__title {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--color-text-muted);
}

.gradient-inspector__body {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.gradient-inspector__field {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.gradient-inspector__label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
}

.gradient-inspector__label {
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--color-text-subtle);
}

.gradient-inspector__hint {
  font-size: 0.7rem;
  color: var(--color-text-muted);
}

.gradient-inspector__angle-input {
  display: flex;
}

.gradient-inspector__angle-input :deep(.ui-number-field) {
  width: 100%;
}

.gradient-inspector__repeating {
  padding-top: var(--space-xs);
  border-top: 1px solid var(--color-border);
}
</style>
