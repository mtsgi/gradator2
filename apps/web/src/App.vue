<script setup lang="ts">
import type {
  Color,
  GradientKind,
  GradientPosition,
  RadialExtent,
  RadialGradient,
  RadialShape,
  RadialSize,
} from '@gradator/core';
import { Code2, Layers, Palette, SlidersHorizontal } from '@lucide/vue';
import { ConfigProvider } from 'reka-ui';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue';
import CssOutputPanel, { type CssOutputMode } from './components/editor/CssOutputPanel.vue';
import EditorHeader from './components/editor/EditorHeader.vue';
import EditorToolbar from './components/editor/EditorToolbar.vue';
import GradientCanvas from './components/editor/GradientCanvas.vue';
import GradientInspector from './components/editor/GradientInspector.vue';
import LinearCanvasGuide from './components/editor/LinearCanvasGuide.vue';
import RadialCanvasGuide from './components/editor/RadialCanvasGuide.vue';
import StopList from './components/editor/StopList.vue';
import StopTrack from './components/editor/StopTrack.vue';
import UiColorEditorPanel, {
  type ColorPickerEventMeta,
} from './components/ui/UiColorEditorPanel.vue';
import { useGestureTransactions } from './composables/useGestureTransactions.ts';
import {
  useGradientState,
  type RadialFallbackOptions,
  type RadialFallbackPrompt,
} from './composables/useGradientState.ts';
import { formatColorCss } from './lib/color-adapter.ts';
import {
  resolveLinearAngleDegrees,
  type CanvasAspectRatio,
  type Rect2D,
} from './lib/linear-geometry.ts';
import { getStopPercent } from './lib/stop-helpers.ts';

type MobileTab = 'gradient' | 'stops' | 'color' | 'css';

const MOBILE_TABS: readonly {
  readonly id: MobileTab;
  readonly label: string;
  readonly icon: Component;
}[] = [
  { id: 'gradient', label: 'Gradient', icon: SlidersHorizontal },
  { id: 'stops', label: 'Stops', icon: Layers },
  { id: 'color', label: '色', icon: Palette },
  { id: 'css', label: 'CSS', icon: Code2 },
];

const {
  gradient,
  selectedStopId,
  lastOperationError,
  serialization,
  declaration,
  serializedCss,
  horizontalTrackCss,
  colorStops,
  canRemoveStop,
  repeatingPeriod,
  hasNonPercentStop,
  selectedStop,
  angleDegrees,
  commitPending,
  cancelPending,
  setKind,
  setRepeating,
  setAngleDegrees,
  setRadialShape,
  setRadialExtent,
  setRadialCustomMode,
  setRadialSize,
  setRadialPosition,
  setRadialPositionAxisPercent,
  resetRadialPosition,
  setStopColor,
  setStopPositionAndOrder,
  addColorStopAt,
  addColorStopNearSelected,
  duplicateColorStop,
  removeColorStop,
  reorderStop,
  selectStop,
} = useGradientState();

const gestureTracker = useGestureTransactions({
  commitPending,
  cancelPending,
});

// UI-only workspace state (strictly separated from the Gradient domain model)
const aspectRatio = ref<CanvasAspectRatio>('1:1');
const showGuide = ref(true);
const cssOutputMode = ref<CssOutputMode>('declaration');
const mobileTab = ref<MobileTab>('gradient');
const isMobileViewport = ref(false);
const previewRect = ref<Rect2D>({ x: 0, y: 0, width: 0, height: 0 });
const radialFallbackPrompt = ref<RadialFallbackPrompt | null>(null);

const copyStatus = ref<'idle' | 'copied' | 'fallback'>('idle');
const copyMessage = ref('');
let copyResetTimer: ReturnType<typeof setTimeout> | null = null;

const colorEditorRef = ref<InstanceType<typeof UiColorEditorPanel> | null>(null);
const cssOutputRef = ref<InstanceType<typeof CssOutputPanel> | null>(null);

let mobileMediaQuery: MediaQueryList | null = null;

function handleMobileMediaChange(event: MediaQueryListEvent): void {
  isMobileViewport.value = event.matches;
}

onMounted(() => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    mobileMediaQuery = window.matchMedia('(max-width: 639px)');
    isMobileViewport.value = mobileMediaQuery.matches;
    mobileMediaQuery.addEventListener('change', handleMobileMediaChange);
  }
});

onBeforeUnmount(() => {
  mobileMediaQuery?.removeEventListener('change', handleMobileMediaChange);
  if (copyResetTimer !== null) {
    clearTimeout(copyResetTimer);
    copyResetTimer = null;
  }
});

watch(showGuide, (visible) => {
  if (!visible) {
    gestureTracker.runDiscrete(() => commitPending(undefined, 'hide-guide'));
  }
});

watch(gradient, () => {
  radialFallbackPrompt.value = null;
});

const effectiveLinearAngle = computed(() => {
  if (angleDegrees.value !== null) {
    return angleDegrees.value;
  }
  const current = gradient.value;
  if (current.kind === 'linear') {
    return resolveLinearAngleDegrees(current.direction, 1, 1);
  }
  return 180;
});

const activeRadialGradient = computed<RadialGradient | null>(() =>
  gradient.value.kind === 'radial' ? gradient.value : null,
);

const activeSerializationResult = computed(() =>
  cssOutputMode.value === 'declaration' ? declaration.value : serialization.value,
);

const activeCssOutput = computed(() =>
  activeSerializationResult.value.ok ? activeSerializationResult.value.css : null,
);

const activeCssErrors = computed(() =>
  activeSerializationResult.value.ok ? [] : activeSerializationResult.value.errors,
);

const activeCssWarnings = computed(() => activeSerializationResult.value.warnings);

const canCopyCss = computed(
  () => activeCssOutput.value !== null && activeCssErrors.value.length === 0,
);

const selectedStopIndex = computed(() =>
  selectedStop.value
    ? colorStops.value.findIndex((stop) => stop.id === selectedStop.value?.id)
    : -1,
);

const selectedStopLabel = computed(() =>
  selectedStopIndex.value >= 0 ? `ストップ ${selectedStopIndex.value + 1}` : '選択中のストップ',
);

const selectedStopPositionText = computed(() => {
  const stop = selectedStop.value;
  if (!stop) {
    return '';
  }
  const pct = getStopPercent(stop);
  if (pct !== null) {
    return `${Number(pct.toFixed(2))}%`;
  }
  return stop.position ? `${stop.position.value}${stop.position.unit}` : 'auto';
});

function getStopColorOperationKey(stopId: string, meta: ColorPickerEventMeta): string {
  const targetStopId = meta.sessionKey ?? stopId;
  return `stop-color:${targetStopId}:${meta.source}`;
}

function handlePreviewRectUpdate(nextRect: Rect2D): void {
  previewRect.value = nextRect;
}

function handleSelectKind(kind: GradientKind): void {
  if (gradient.value.kind === kind || kind === 'conic') {
    return;
  }
  radialFallbackPrompt.value = null;
  colorEditorRef.value?.flushPending();
  gestureTracker.runDiscrete(() => setKind(kind));
}

function handleAngleLiveUpdate(degrees: number, gestureId: number): void {
  gestureTracker.runLive(gestureId, 'set-angle', (opts) => setAngleDegrees(degrees, opts));
}

function handleAngleLiveCommit(_degrees: number, gestureId: number): void {
  gestureTracker.commit('set-angle', gestureId);
}

function handleAngleLiveCancel(gestureId: number): void {
  gestureTracker.cancel('set-angle', gestureId);
}

function handleAngleDiscreteUpdate(degrees: number): void {
  gestureTracker.runDiscrete(() => setAngleDegrees(degrees, { commit: true }));
}

function handleRadialShapeChange(shape: RadialShape, options?: RadialFallbackOptions): void {
  const result = gestureTracker.runDiscrete(() =>
    setRadialShape(
      shape,
      {
        width: previewRect.value.width,
        height: previewRect.value.height,
      },
      options,
    ),
  );
  if (
    !result.ok &&
    result.conversionKind === 'fallback-extent' &&
    result.fallbackReplacementSize !== undefined
  ) {
    radialFallbackPrompt.value = {
      kind: 'shape-to-circle',
      conversionKind: 'fallback-extent',
      targetShape: shape,
      replacementSize: result.fallbackReplacementSize,
    };
    return;
  }
  radialFallbackPrompt.value = null;
}

function handleRadialExtentChange(extent: RadialExtent): void {
  radialFallbackPrompt.value = null;
  gestureTracker.runDiscrete(() => setRadialExtent(extent));
}

function handleRadialCustomSizeSelect(options?: RadialFallbackOptions): void {
  const result = gestureTracker.runDiscrete(() =>
    setRadialCustomMode(
      {
        width: previewRect.value.width,
        height: previewRect.value.height,
      },
      options,
    ),
  );
  if (
    !result.ok &&
    result.conversionKind === 'fallback-replace' &&
    result.fallbackReplacementSize !== undefined
  ) {
    radialFallbackPrompt.value = {
      kind: 'extent-to-custom',
      conversionKind: 'fallback-replace',
      reason: result.fallbackReason ?? 'non-finite',
      unsupportedUnits: result.fallbackUnsupportedUnits ?? [],
      replacementSize: result.fallbackReplacementSize,
    };
    return;
  }
  radialFallbackPrompt.value = null;
}

function handleDismissRadialFallbackPrompt(): void {
  radialFallbackPrompt.value = null;
}

function handleRadialSizeDiscreteUpdate(size: RadialSize): void {
  radialFallbackPrompt.value = null;
  gestureTracker.runDiscrete(() => setRadialSize(size, { commit: true }));
}

function handleRadialPositionAxisDiscreteUpdate(axis: 'x' | 'y', percent: number): void {
  radialFallbackPrompt.value = null;
  gestureTracker.runDiscrete(() => setRadialPositionAxisPercent(axis, percent, { commit: true }));
}

function handleRadialPositionReset(): void {
  radialFallbackPrompt.value = null;
  gestureTracker.runDiscrete(() => resetRadialPosition());
}

function handleRadialCenterLiveUpdate(position: GradientPosition, gestureId: number): void {
  gestureTracker.runLive(gestureId, 'radial-center', (opts) => setRadialPosition(position, opts));
}

function handleRadialCenterLiveCommit(_position: GradientPosition, gestureId: number): void {
  gestureTracker.commit('radial-center', gestureId);
}

function handleRadialCenterLiveCancel(gestureId: number): void {
  gestureTracker.cancel('radial-center', gestureId);
}

function handleRadialRadiusLiveUpdate(axis: 'x' | 'y', size: RadialSize, gestureId: number): void {
  gestureTracker.runLive(gestureId, `radial-radius-${axis}`, (opts) => setRadialSize(size, opts));
}

function handleRadialRadiusLiveCommit(axis: 'x' | 'y', _size: RadialSize, gestureId: number): void {
  gestureTracker.commit(`radial-radius-${axis}`, gestureId);
}

function handleRadialRadiusLiveCancel(axis: 'x' | 'y', gestureId: number): void {
  gestureTracker.cancel(`radial-radius-${axis}`, gestureId);
}

function handleRepeatingChange(repeating: boolean): void {
  gestureTracker.runDiscrete(() => setRepeating(repeating));
}

function handleSelectStop(stopId: string): void {
  if (selectedStopId.value !== stopId) {
    colorEditorRef.value?.flushPending();
  }
  selectStop(stopId);
}

function handleEditStopColor(stopId: string): void {
  handleSelectStop(stopId);
  if (isMobileViewport.value) {
    selectMobileTab('color');
  }
}

function handleStopPositionLiveUpdate(stopId: string, percent: number, gestureId: number): void {
  gestureTracker.runLive(gestureId, `stop-position:${stopId}`, (opts) =>
    setStopPositionAndOrder(stopId, percent, opts),
  );
}

function handleStopPositionLiveCommit(stopId: string, _percent: number, gestureId: number): void {
  gestureTracker.commit(`stop-position:${stopId}`, gestureId);
}

function handleStopPositionLiveCancel(stopId: string, gestureId: number): void {
  gestureTracker.cancel(`stop-position:${stopId}`, gestureId);
}

function handleStopPositionDiscreteUpdate(stopId: string, percent: number): void {
  gestureTracker.runDiscrete(() => setStopPositionAndOrder(stopId, percent, { commit: true }));
}

function handleAddStopAt(percent: number): void {
  colorEditorRef.value?.flushPending();
  gestureTracker.runDiscrete(() => addColorStopAt(percent));
}

function handleAddStopNearSelected(): void {
  colorEditorRef.value?.flushPending();
  gestureTracker.runDiscrete(() => addColorStopNearSelected());
}

function handleDuplicateStop(stopId: string): void {
  colorEditorRef.value?.flushPending();
  gestureTracker.runDiscrete(() => duplicateColorStop(stopId));
}

function handleRemoveStop(stopId: string): void {
  colorEditorRef.value?.flushPending();
  gestureTracker.runDiscrete(() => removeColorStop(stopId));
}

function handleReorderStop(stopId: string, direction: 'prev' | 'next'): void {
  gestureTracker.runDiscrete(() => reorderStop(stopId, direction));
}

function handleSelectedColorUpdate(nextColor: Color, meta: ColorPickerEventMeta): void {
  const targetStopId = meta.sessionKey ?? selectedStop.value?.id;
  if (!targetStopId) {
    return;
  }
  const operationKey = getStopColorOperationKey(targetStopId, meta);
  gestureTracker.runLive(meta.gestureId, operationKey, (opts) =>
    setStopColor(targetStopId, nextColor, opts),
  );
}

function handleSelectedColorCommit(_nextColor: Color, meta: ColorPickerEventMeta): void {
  const targetStopId = meta.sessionKey ?? selectedStop.value?.id;
  if (!targetStopId) {
    return;
  }
  gestureTracker.commit(getStopColorOperationKey(targetStopId, meta), meta.gestureId);
}

function handleSelectedColorCancel(meta: ColorPickerEventMeta): void {
  const targetStopId = meta.sessionKey ?? selectedStop.value?.id;
  if (!targetStopId) {
    return;
  }
  gestureTracker.cancel(getStopColorOperationKey(targetStopId, meta), meta.gestureId);
}

function selectMobileTab(nextTab: MobileTab): void {
  if (mobileTab.value === 'color' && nextTab !== 'color') {
    colorEditorRef.value?.flushPending();
  }
  mobileTab.value = nextTab;
}

function handleMobileTabKeyDown(event: KeyboardEvent): void {
  const currentIndex = MOBILE_TABS.findIndex((tab) => tab.id === mobileTab.value);
  if (currentIndex === -1) {
    return;
  }
  let nextIndex: number | null = null;
  if (event.key === 'ArrowRight') {
    nextIndex = (currentIndex + 1) % MOBILE_TABS.length;
  } else if (event.key === 'ArrowLeft') {
    nextIndex = (currentIndex - 1 + MOBILE_TABS.length) % MOBILE_TABS.length;
  } else if (event.key === 'Home') {
    nextIndex = 0;
  } else if (event.key === 'End') {
    nextIndex = MOBILE_TABS.length - 1;
  }
  if (nextIndex === null) {
    return;
  }
  event.preventDefault();
  selectMobileTab(MOBILE_TABS[nextIndex].id);
}

function clearCopyFeedbackSoon(delayMs: number): void {
  if (copyResetTimer !== null) {
    clearTimeout(copyResetTimer);
  }
  copyResetTimer = setTimeout(() => {
    copyStatus.value = 'idle';
    copyMessage.value = '';
    copyResetTimer = null;
  }, delayMs);
}

async function handleCopyCss(): Promise<void> {
  const text = activeCssOutput.value;
  if (text === null || activeCssErrors.value.length > 0) {
    return;
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copyStatus.value = 'copied';
      copyMessage.value = 'CSS をクリップボードにコピーしました。';
      clearCopyFeedbackSoon(2500);
      return;
    }
    throw new Error('Clipboard API unavailable');
  } catch {
    if (isMobileViewport.value) {
      selectMobileTab('css');
    }
    await nextTick();
    cssOutputRef.value?.selectOutputText();
    copyStatus.value = 'fallback';
    copyMessage.value =
      'クリップボードへ自動コピーできませんでした。選択済みの CSS を手動でコピーしてください。';
    clearCopyFeedbackSoon(5000);
  }
}
</script>

<template>
  <ConfigProvider dir="ltr">
    <div class="editor-shell">
      <EditorHeader />
      <EditorToolbar
        :active-kind="gradient.kind"
        :can-copy="canCopyCss"
        :copy-status="copyStatus"
        @select:kind="handleSelectKind"
        @copy="handleCopyCss"
      />

      <main class="workspace-grid">
        <div class="workspace-canvas">
          <GradientCanvas
            v-model:aspect-ratio="aspectRatio"
            v-model:show-guide="showGuide"
            :serialized-css="serializedCss"
            @update:preview-rect="handlePreviewRectUpdate"
          >
            <template
              #guide="{ stageWidth, stageHeight, previewRect: slotPreviewRect, angleHandleOffset }"
            >
              <LinearCanvasGuide
                v-if="gradient.kind === 'linear'"
                :stage-width="stageWidth"
                :stage-height="stageHeight"
                :preview-rect="slotPreviewRect"
                :angle-handle-offset="angleHandleOffset"
                :direction="gradient.direction"
                :repeating="gradient.repeating"
                :repeating-period="repeatingPeriod"
                :color-stops="colorStops"
                :selected-stop-id="selectedStop?.id ?? null"
                :can-remove-stop="canRemoveStop"
                @update:angle="handleAngleLiveUpdate"
                @commit:angle="handleAngleLiveCommit"
                @cancel:angle="handleAngleLiveCancel"
                @select:stop="handleSelectStop"
                @update:stop-position="handleStopPositionLiveUpdate"
                @commit:stop-position="handleStopPositionLiveCommit"
                @cancel:stop-position="handleStopPositionLiveCancel"
                @add:stop-at="handleAddStopAt"
                @remove:stop="handleRemoveStop"
              />
              <RadialCanvasGuide
                v-else-if="gradient.kind === 'radial'"
                :stage-width="stageWidth"
                :stage-height="stageHeight"
                :preview-rect="slotPreviewRect"
                :gradient="gradient"
                :repeating="gradient.repeating"
                :repeating-period="repeatingPeriod"
                :color-stops="colorStops"
                :selected-stop-id="selectedStop?.id ?? null"
                :can-remove-stop="canRemoveStop"
                :has-non-percent-stop="hasNonPercentStop"
                @update:center="handleRadialCenterLiveUpdate"
                @commit:center="handleRadialCenterLiveCommit"
                @cancel:center="handleRadialCenterLiveCancel"
                @update:radius="handleRadialRadiusLiveUpdate"
                @commit:radius="handleRadialRadiusLiveCommit"
                @cancel:radius="handleRadialRadiusLiveCancel"
                @select:stop="handleSelectStop"
                @update:stop-position="handleStopPositionLiveUpdate"
                @commit:stop-position="handleStopPositionLiveCommit"
                @cancel:stop-position="handleStopPositionLiveCancel"
                @add:stop-at="handleAddStopAt"
                @remove:stop="handleRemoveStop"
              />
            </template>
          </GradientCanvas>
        </div>

        <div class="workspace-track">
          <StopTrack
            :color-stops="colorStops"
            :selected-stop-id="selectedStop?.id ?? null"
            :horizontal-track-css="horizontalTrackCss"
            :repeating="gradient.repeating"
            :repeating-period="repeatingPeriod"
            :can-remove-stop="canRemoveStop"
            :has-non-percent-stop="hasNonPercentStop"
            @select:stop="handleSelectStop"
            @update:stop-position="handleStopPositionLiveUpdate"
            @commit:stop-position="handleStopPositionLiveCommit"
            @cancel:stop-position="handleStopPositionLiveCancel"
            @add:stop-at="handleAddStopAt"
            @add:stop-near-selected="handleAddStopNearSelected"
            @remove:stop="handleRemoveStop"
          />
        </div>

        <!-- Mobile 4-tab bar (<640px) -->
        <div
          v-if="isMobileViewport"
          class="mobile-tabs"
          role="tablist"
          aria-label="編集パネル切替"
          data-testid="mobile-tabs"
          @keydown="handleMobileTabKeyDown"
        >
          <button
            v-for="tab in MOBILE_TABS"
            :id="`mobile-tab-${tab.id}`"
            :key="tab.id"
            type="button"
            role="tab"
            class="mobile-tabs__btn"
            :aria-selected="mobileTab === tab.id"
            :aria-controls="`mobile-panel-${tab.id}`"
            :tabindex="mobileTab === tab.id ? 0 : -1"
            :data-testid="`mobile-tab-${tab.id}`"
            @click="selectMobileTab(tab.id)"
          >
            <component :is="tab.icon" :size="16" class="ui-icon" aria-hidden="true" />
            <span class="mobile-tabs__label">{{ tab.label }}</span>
          </button>
        </div>

        <aside
          v-show="!isMobileViewport || mobileTab !== 'css'"
          class="workspace-inspector"
          aria-label="インスペクター"
        >
          <div
            v-show="!isMobileViewport || mobileTab === 'gradient' || mobileTab === 'stops'"
            class="inspector-col-primary"
          >
            <div
              v-show="!isMobileViewport || mobileTab === 'gradient'"
              id="mobile-panel-gradient"
              :role="isMobileViewport ? 'tabpanel' : undefined"
              :aria-labelledby="isMobileViewport ? 'mobile-tab-gradient' : undefined"
              class="inspector-card"
            >
              <GradientInspector
                :kind="gradient.kind"
                :angle-degrees="effectiveLinearAngle"
                :radial-gradient="activeRadialGradient"
                :radial-fallback-prompt="radialFallbackPrompt"
                :preview-width="previewRect.width"
                :preview-height="previewRect.height"
                :repeating="gradient.repeating"
                @update:angle-live="handleAngleLiveUpdate"
                @commit:angle-live="handleAngleLiveCommit"
                @cancel:angle-live="handleAngleLiveCancel"
                @update:angle-discrete="handleAngleDiscreteUpdate"
                @update:radial-shape="handleRadialShapeChange"
                @update:radial-extent="handleRadialExtentChange"
                @select:radial-custom-size="handleRadialCustomSizeSelect"
                @dismiss:radial-fallback-prompt="handleDismissRadialFallbackPrompt"
                @update:radial-size="handleRadialSizeDiscreteUpdate"
                @update:radial-position-axis-percent="handleRadialPositionAxisDiscreteUpdate"
                @reset:radial-position="handleRadialPositionReset"
                @update:repeating="handleRepeatingChange"
              />
            </div>

            <div
              v-show="!isMobileViewport || mobileTab === 'stops'"
              id="mobile-panel-stops"
              :role="isMobileViewport ? 'tabpanel' : undefined"
              :aria-labelledby="isMobileViewport ? 'mobile-tab-stops' : undefined"
              class="inspector-card"
            >
              <StopList
                :all-stops="gradient.stops"
                :color-stops="colorStops"
                :selected-stop-id="selectedStop?.id ?? null"
                :can-remove-stop="canRemoveStop"
                @select:stop="handleSelectStop"
                @edit:stop-color="handleEditStopColor"
                @update:stop-position="handleStopPositionDiscreteUpdate"
                @add:stop="handleAddStopNearSelected"
                @duplicate:stop="handleDuplicateStop"
                @remove:stop="handleRemoveStop"
                @reorder:stop="handleReorderStop"
              />
            </div>
          </div>

          <div
            v-show="!isMobileViewport || mobileTab === 'color'"
            id="mobile-panel-color"
            :role="isMobileViewport ? 'tabpanel' : undefined"
            :aria-labelledby="isMobileViewport ? 'mobile-tab-color' : undefined"
            class="inspector-card inspector-col-color"
            data-testid="selected-color-panel"
          >
            <div v-if="selectedStop" class="selected-color__header">
              <h2 class="selected-color__title">選択中の色</h2>
              <div class="selected-color__badge">
                <span class="selected-color__swatch checkerboard-bg" aria-hidden="true">
                  <span
                    class="selected-color__swatch-fill"
                    :style="{ backgroundColor: formatColorCss(selectedStop.color) }"
                  />
                </span>
                <span class="selected-color__meta" data-testid="selected-stop-meta">
                  {{ selectedStopLabel }} ({{ selectedStopPositionText }})
                </span>
              </div>
            </div>

            <UiColorEditorPanel
              v-if="selectedStop"
              ref="colorEditorRef"
              :model-value="selectedStop.color"
              :label="selectedStopLabel"
              :session-key="selectedStop.id"
              @update:model-value="handleSelectedColorUpdate"
              @commit="handleSelectedColorCommit"
              @cancel="handleSelectedColorCancel"
            />
          </div>
        </aside>

        <div
          v-show="!isMobileViewport || mobileTab === 'css'"
          id="mobile-panel-css"
          :role="isMobileViewport ? 'tabpanel' : undefined"
          :aria-labelledby="isMobileViewport ? 'mobile-tab-css' : undefined"
          class="workspace-css"
        >
          <CssOutputPanel
            ref="cssOutputRef"
            v-model:mode="cssOutputMode"
            :output-text="activeCssOutput"
            :errors="activeCssErrors"
            :warnings="activeCssWarnings"
            :copy-status="copyStatus"
            :copy-message="copyMessage"
            @copy="handleCopyCss"
          />
          <p v-if="lastOperationError" class="operation-error" role="alert">
            {{ lastOperationError.code }}: {{ lastOperationError.message }}
          </p>
        </div>
      </main>
    </div>
  </ConfigProvider>
</template>

<style scoped>
.editor-shell {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  background-color: var(--color-bg);
}

.workspace-grid {
  flex: 1 1 auto;
  display: grid;
  grid-template-columns: minmax(0, 1fr) var(--inspector-width);
  grid-template-rows: auto auto 1fr;
  grid-template-areas:
    'canvas inspector'
    'track inspector'
    'css inspector';
  gap: var(--space-md);
  padding: var(--space-md) var(--space-lg) var(--space-lg);
  align-items: start;
  width: 100%;
  max-width: 1600px;
  margin: 0 auto;
}

.workspace-canvas {
  grid-area: canvas;
  min-width: 0;
}

.workspace-track {
  grid-area: track;
  min-width: 0;
}

.workspace-css {
  grid-area: css;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.workspace-inspector {
  grid-area: inspector;
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
  min-width: 0;
}

.inspector-col-primary {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
  min-width: 0;
}

.inspector-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
  padding: var(--space-md);
  background-color: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  min-width: 0;
}

.selected-color__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
}

.selected-color__title {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--color-text-muted);
}

.selected-color__badge {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  min-width: 0;
}

.selected-color__swatch {
  position: relative;
  display: block;
  width: 1rem;
  height: 1rem;
  border-radius: var(--radius-xs);
  border: 1px solid var(--color-border-strong);
  overflow: hidden;
  flex-shrink: 0;
}

.selected-color__swatch-fill {
  position: absolute;
  inset: 0;
}

.selected-color__meta {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--color-text-subtle);
  white-space: nowrap;
}

.operation-error {
  margin: 0;
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-sm);
  background-color: var(--color-danger-subtle);
  color: var(--color-danger);
  font-size: var(--text-xs);
}

/* Tablet / intermediate width (640px - 1099px): vertical + 2-column inspector */
@media (max-width: 1099px) {
  .workspace-grid {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto;
    grid-template-areas:
      'canvas'
      'track'
      'inspector'
      'css';
    padding: var(--space-md);
  }

  .workspace-inspector {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
  }
}

/* Mobile (<640px): Canvas + StopTrack on top, 4-tab panel below */
@media (max-width: 639px) {
  .workspace-grid {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-sm);
    padding: var(--space-sm);
  }

  .mobile-tabs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 2px;
    padding: 3px;
    background-color: var(--color-surface-subtle);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    width: 100%;
    min-width: 0;
  }

  .mobile-tabs__btn {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-height: 3rem;
    padding: var(--space-2xs);
    border: 0;
    border-radius: var(--radius-sm);
    background-color: transparent;
    color: var(--color-text-muted);
    font-size: 0.7rem;
    font-weight: 600;
    line-height: 1.1;
    cursor: pointer;
    white-space: nowrap;
    min-width: 0;
    -webkit-tap-highlight-color: transparent;
    transition:
      background-color var(--duration-fast) var(--easing-standard),
      color var(--duration-fast) var(--easing-standard);
  }

  .mobile-tabs__label {
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }

  .mobile-tabs__btn[aria-selected='true'] {
    background-color: var(--color-control);
    color: var(--color-text);
  }

  .workspace-inspector {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    width: 100%;
  }

  .inspector-col-primary,
  .inspector-card,
  .workspace-css {
    width: 100%;
  }
}
</style>
