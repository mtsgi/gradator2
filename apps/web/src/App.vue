<script setup lang="ts">
import type {
  Angle,
  AnglePercentage,
  AngleUnit,
  Color,
  ConicGradient,
  Gradient,
  GradientKind,
  GradientPosition,
  RadialExtent,
  RadialGradient,
  RadialShape,
  RadialSize,
} from '@gradator/core';
import { Bookmark, Code2, Layers, Palette, SlidersHorizontal } from '@lucide/vue';
import { ConfigProvider } from 'reka-ui';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue';
import ConicCanvasGuide from './components/editor/ConicCanvasGuide.vue';
import CssOutputPanel, { type CssOutputMode } from './components/editor/CssOutputPanel.vue';
import EditorFooter from './components/editor/EditorFooter.vue';
import EditorHeader from './components/editor/EditorHeader.vue';
import EditorToolbar from './components/editor/EditorToolbar.vue';
import GradientCanvas from './components/editor/GradientCanvas.vue';
import GradientInspector from './components/editor/GradientInspector.vue';
import LinearCanvasGuide from './components/editor/LinearCanvasGuide.vue';
import RadialCanvasGuide from './components/editor/RadialCanvasGuide.vue';
import StopList from './components/editor/StopList.vue';
import StopTrack from './components/editor/StopTrack.vue';
import CssImportDialog from './components/presets/CssImportDialog.vue';
import OverwriteConflictDialog from './components/presets/OverwriteConflictDialog.vue';
import PresetDeleteDialog from './components/presets/PresetDeleteDialog.vue';
import PresetJsonImportDialog from './components/presets/PresetJsonImportDialog.vue';
import PresetNameDialog, {
  type PresetNameDialogMode,
} from './components/presets/PresetNameDialog.vue';
import PresetPanel from './components/presets/PresetPanel.vue';
import StorageRecoveryDialog, {
  type StorageRecoveryMode,
} from './components/presets/StorageRecoveryDialog.vue';
import UnsavedChangesDialog from './components/presets/UnsavedChangesDialog.vue';
import UiColorEditorPanel, {
  type ColorPickerEventMeta,
} from './components/ui/UiColorEditorPanel.vue';
import UiDialog from './components/ui/UiDialog.vue';
import { useGestureTransactions } from './composables/useGestureTransactions.ts';
import {
  isSameGradient,
  useGradientState,
  type KindSwitchConfirmationPrompt,
  type RadialFallbackOptions,
  type RadialFallbackPrompt,
} from './composables/useGradientState.ts';
import { usePresetState } from './composables/usePresetState.ts';
import { formatColorCss } from './lib/color-adapter.ts';
import {
  formatStopPositionText,
  inspectKindSwitchCompatibility,
  type ConicStopUnit,
} from './lib/conic-geometry.ts';
import {
  resolveLinearAngleDegrees,
  type CanvasAspectRatio,
  type Rect2D,
} from './lib/linear-geometry.ts';
import type { StorageRawSnapshot } from './lib/preset-repository.ts';
import { cloneUserPreset, type BuiltinPreset, type UserPreset } from './lib/preset-schema.ts';

type MobileTab = 'gradient' | 'stops' | 'color' | 'css' | 'presets';

const MOBILE_TABS: readonly {
  readonly id: MobileTab;
  readonly label: string;
  readonly icon: Component;
}[] = [
  { id: 'gradient', label: 'Gradient', icon: SlidersHorizontal },
  { id: 'stops', label: 'Stops', icon: Layers },
  { id: 'color', label: '色', icon: Palette },
  { id: 'css', label: 'CSS', icon: Code2 },
  { id: 'presets', label: 'Presets', icon: Bookmark },
];

const KIND_LABELS: Readonly<Record<GradientKind, string>> = {
  linear: 'Linear',
  radial: 'Radial',
  conic: 'Conic',
};

const {
  gradient,
  selectedStopId,
  lastOperationError,
  serialization,
  declaration,
  serializedCss,
  horizontalTrackCss,
  trackFallbackReason,
  colorStops,
  canRemoveStop,
  repeatingPeriod,
  conicRepeatingPeriod,
  hasNonPercentStop,
  hasOmittedStopPosition,
  selectedStop,
  angleDegrees,
  replaceGradient,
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
  setConicAngle,
  setConicAngleUnit,
  setConicPosition,
  setConicPositionAxisPercent,
  resetConicPosition,
  setStopColor,
  setStopPositionAndOrder,
  setStopPositionValueAndOrder,
  setStopUnit,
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
const kindSwitchPrompt = ref<KindSwitchConfirmationPrompt | null>(null);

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

watch(gradient, (nextGradient) => {
  radialFallbackPrompt.value = null;
  const activePrompt = kindSwitchPrompt.value;
  if (activePrompt !== null && !isSameGradient(nextGradient, activePrompt.expectedGradient)) {
    const freshPlan = inspectKindSwitchCompatibility(nextGradient, activePrompt.targetKind);
    if (!freshPlan.compatible) {
      kindSwitchPrompt.value = { ...freshPlan, isStaleReconfirm: true };
    } else {
      kindSwitchPrompt.value = null;
    }
  }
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

const activeConicGradient = computed<ConicGradient | null>(() =>
  gradient.value.kind === 'conic' ? gradient.value : null,
);

const kindSwitchDialogTitle = computed(() => {
  const prompt = kindSwitchPrompt.value;
  if (!prompt) {
    return '種別切替の確認';
  }
  return `${KIND_LABELS[prompt.sourceKind]} → ${KIND_LABELS[prompt.targetKind]} の種別切替確認`;
});

const kindSwitchConfirmLabel = computed(() => {
  const prompt = kindSwitchPrompt.value;
  if (!prompt) {
    return '確認して切り替える';
  }
  if (prompt.recommendedStrategy === 'convert-angle') {
    return `% に換算して ${KIND_LABELS[prompt.targetKind]} へ切替`;
  }
  return `内容を確認して ${KIND_LABELS[prompt.targetKind]} へ切替`;
});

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
  return formatStopPositionText(stop.position);
});

function getStopColorOperationKey(stopId: string, meta: ColorPickerEventMeta): string {
  const targetStopId = meta.sessionKey ?? stopId;
  return `stop-color:${targetStopId}:${meta.source}`;
}

function handlePreviewRectUpdate(nextRect: Rect2D): void {
  previewRect.value = nextRect;
}

function handleSelectKind(kind: GradientKind): void {
  if (gradient.value.kind === kind) {
    return;
  }
  radialFallbackPrompt.value = null;
  // Flush any pending color or pointer edit BEFORE inspecting compatibility so
  // the confirmation dialog reflects the exact committed model state.
  colorEditorRef.value?.flushPending();
  const result = gestureTracker.runDiscrete(() => setKind(kind));
  if (!result.ok && result.kindSwitchPrompt !== undefined) {
    kindSwitchPrompt.value = result.kindSwitchPrompt;
    return;
  }
  kindSwitchPrompt.value = null;
}

function handleConfirmKindSwitch(): void {
  const prompt = kindSwitchPrompt.value;
  if (!prompt || prompt.recommendedStrategy === null) {
    kindSwitchPrompt.value = null;
    return;
  }
  colorEditorRef.value?.flushPending();
  const strategy = prompt.recommendedStrategy;
  const result = gestureTracker.runDiscrete(() =>
    setKind(prompt.targetKind, {
      incompatibleStopPosition: strategy,
      expectedGradient: prompt.expectedGradient,
    }),
  );
  if (!result.ok && result.kindSwitchStale && result.kindSwitchPrompt !== undefined) {
    if (!result.kindSwitchPrompt.compatible) {
      kindSwitchPrompt.value = { ...result.kindSwitchPrompt, isStaleReconfirm: true };
    } else {
      kindSwitchPrompt.value = null;
    }
    return;
  }
  kindSwitchPrompt.value = null;
}

function handleCancelKindSwitch(): void {
  kindSwitchPrompt.value = null;
}

function handleKindSwitchDialogOpenChange(open: boolean): void {
  if (!open) {
    kindSwitchPrompt.value = null;
  }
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

function handleConicCenterLiveUpdate(position: GradientPosition, gestureId: number): void {
  gestureTracker.runLive(gestureId, 'conic-center', (opts) => setConicPosition(position, opts));
}

function handleConicCenterLiveCommit(_position: GradientPosition, gestureId: number): void {
  gestureTracker.commit('conic-center', gestureId);
}

function handleConicCenterLiveCancel(gestureId: number): void {
  gestureTracker.cancel('conic-center', gestureId);
}

function handleConicStartAngleLiveUpdate(nextAngle: Angle, gestureId: number): void {
  gestureTracker.runLive(gestureId, 'conic-angle', (opts) => setConicAngle(nextAngle, opts));
}

function handleConicStartAngleLiveCommit(_nextAngle: Angle, gestureId: number): void {
  gestureTracker.commit('conic-angle', gestureId);
}

function handleConicStartAngleLiveCancel(gestureId: number): void {
  gestureTracker.cancel('conic-angle', gestureId);
}

function handleConicAngleDiscreteUpdate(nextAngle: Angle): void {
  gestureTracker.runDiscrete(() => setConicAngle(nextAngle, { commit: true }));
}

function handleConicAngleUnitChange(unit: AngleUnit): void {
  gestureTracker.runDiscrete(() => setConicAngleUnit(unit));
}

function handleConicPositionAxisDiscreteUpdate(axis: 'x' | 'y', percent: number): void {
  gestureTracker.runDiscrete(() => setConicPositionAxisPercent(axis, percent, { commit: true }));
}

function handleConicPositionReset(): void {
  gestureTracker.runDiscrete(() => resetConicPosition());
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

function handleStopPositionValueLiveUpdate(
  stopId: string,
  position: AnglePercentage,
  gestureId: number,
): void {
  gestureTracker.runLive(gestureId, `stop-position:${stopId}`, (opts) =>
    setStopPositionValueAndOrder(stopId, position, opts),
  );
}

function handleStopPositionValueLiveCommit(
  stopId: string,
  _position: AnglePercentage,
  gestureId: number,
): void {
  gestureTracker.commit(`stop-position:${stopId}`, gestureId);
}

function handleStopPositionValueLiveCancel(stopId: string, gestureId: number): void {
  gestureTracker.cancel(`stop-position:${stopId}`, gestureId);
}

function handleStopPositionValueDiscreteUpdate(stopId: string, position: AnglePercentage): void {
  gestureTracker.runDiscrete(() =>
    setStopPositionValueAndOrder(stopId, position, { commit: true }),
  );
}

function handleStopUnitChange(stopId: string, unit: ConicStopUnit): void {
  gestureTracker.runDiscrete(() => setStopUnit(stopId, unit));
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

// Preset management, JSON import/export, localStorage backup/recovery, and CSS import UI
const presetState = usePresetState({
  gradient,
  replaceGradient,
  beforeCommitEdit: () => {
    colorEditorRef.value?.flushPending();
    gestureTracker.runDiscrete(() => commitPending(undefined, 'preset-action'));
  },
  afterReplaceGradient: () => {
    void nextTick(() => {
      colorEditorRef.value?.resetSession();
    });
  },
});

const nameDialogState = ref<{
  open: boolean;
  mode: PresetNameDialogMode;
  initialName: string;
  targetPresetId: string | null;
  errorMessage: string | null;
  submitting: boolean;
}>({
  open: false,
  mode: 'save-new',
  initialName: '',
  targetPresetId: null,
  errorMessage: null,
  submitting: false,
});

const deleteDialogTarget = ref<UserPreset | null>(null);
const deleteDialogStaleReconfirm = ref(false);
const deleteDialogError = ref<string | null>(null);
const unsavedError = ref<string | null>(null);
const overwriteConflictError = ref<string | null>(null);
const jsonImportOpen = ref(false);
const cssImportOpen = ref(false);

const recoveryDialogState = ref<{
  open: boolean;
  mode: StorageRecoveryMode;
  expectedSnapshot: StorageRawSnapshot;
  staleConflictMessage: string | null;
  errorMessage: string | null;
} | null>(null);

function buildDefaultSaveName(): string {
  const link = presetState.activePresetLink.value;
  if (link.source === 'builtin' || link.source === 'user') {
    return `${link.name} (コピー)`;
  }
  const kindLabel = KIND_LABELS[gradient.value.kind];
  return gradient.value.repeating ? `Repeating ${kindLabel} Gradient` : `${kindLabel} Gradient`;
}

function handleOpenSaveNew(): void {
  nameDialogState.value = {
    open: true,
    mode: 'save-new',
    initialName: buildDefaultSaveName(),
    targetPresetId: null,
    errorMessage: null,
    submitting: false,
  };
}

function handleOpenSaveAs(): void {
  nameDialogState.value = {
    open: true,
    mode: 'save-as',
    initialName: buildDefaultSaveName(),
    targetPresetId: null,
    errorMessage: null,
    submitting: false,
  };
}

function handleOpenRename(preset: UserPreset): void {
  nameDialogState.value = {
    open: true,
    mode: 'rename',
    initialName: preset.name,
    targetPresetId: preset.id,
    errorMessage: null,
    submitting: false,
  };
}

function handleNameDialogOpenChange(open: boolean): void {
  if (!open) {
    nameDialogState.value = {
      ...nameDialogState.value,
      open: false,
      errorMessage: null,
      submitting: false,
    };
  }
}

async function handleNameDialogSubmit(name: string): Promise<void> {
  nameDialogState.value = {
    ...nameDialogState.value,
    submitting: true,
    errorMessage: null,
  };

  try {
    const mode = nameDialogState.value.mode;
    if (mode === 'rename' && nameDialogState.value.targetPresetId !== null) {
      const res = await presetState.renamePreset(nameDialogState.value.targetPresetId, name);
      if (!res.ok) {
        nameDialogState.value = {
          ...nameDialogState.value,
          submitting: false,
          errorMessage: res.message,
        };
        return;
      }
      nameDialogState.value = { ...nameDialogState.value, open: false, submitting: false };
      return;
    }

    if (mode === 'save-before-load') {
      const res = await presetState.confirmLoadSaveAndProceed({ mode: 'save-as', name });
      if (!res.ok) {
        nameDialogState.value = {
          ...nameDialogState.value,
          submitting: false,
          errorMessage: res.message,
        };
        return;
      }
      nameDialogState.value = { ...nameDialogState.value, open: false, submitting: false };
      unsavedError.value = null;
      return;
    }

    const res = await presetState.saveAsNewPreset(name);
    if (!res.ok) {
      nameDialogState.value = {
        ...nameDialogState.value,
        submitting: false,
        errorMessage: res.message,
      };
      return;
    }
    nameDialogState.value = { ...nameDialogState.value, open: false, submitting: false };
  } finally {
    if (nameDialogState.value.submitting) {
      nameDialogState.value = { ...nameDialogState.value, submitting: false };
    }
  }
}

async function handleOverwriteActive(): Promise<void> {
  overwriteConflictError.value = null;
  await presetState.overwriteActivePreset();
}

async function handleConfirmOverwriteConflict(): Promise<void> {
  const conflict = presetState.overwriteConflict.value;
  if (!conflict) {
    return;
  }
  overwriteConflictError.value = null;
  if (conflict.forPendingLoad) {
    const res = await presetState.confirmLoadSaveAndProceed({
      mode: 'overwrite',
      confirmedExternalSnapshot: conflict.externalPreset,
    });
    if (!res.ok && res.code !== 'EXTERNAL_MODIFIED') {
      overwriteConflictError.value = res.message;
    }
    return;
  }
  const res = await presetState.overwriteActivePreset({
    confirmedExternalSnapshot: conflict.externalPreset,
  });
  if (!res.ok && res.code !== 'EXTERNAL_MODIFIED') {
    overwriteConflictError.value = res.message;
  }
}

function handleSaveAsFromOverwriteConflict(): void {
  const isForPendingLoad = presetState.overwriteConflict.value?.forPendingLoad ?? false;
  presetState.dismissOverwriteConflict();
  overwriteConflictError.value = null;
  nameDialogState.value = {
    open: true,
    mode: isForPendingLoad ? 'save-before-load' : 'save-as',
    initialName: buildDefaultSaveName(),
    targetPresetId: null,
    errorMessage: null,
    submitting: false,
  };
}

function handleCancelOverwriteConflict(): void {
  presetState.dismissOverwriteConflict();
  overwriteConflictError.value = null;
}

function handleLoadBuiltinPreset(preset: BuiltinPreset): void {
  unsavedError.value = null;
  presetState.requestLoad({ source: 'builtin', preset });
}

function handleLoadUserPreset(preset: UserPreset): void {
  unsavedError.value = null;
  presetState.requestLoad({ source: 'user', preset });
}

function handleOpenCssGradientInEditor(parsedGradient: Gradient, label: string): void {
  unsavedError.value = null;
  cssImportOpen.value = false;
  presetState.requestLoad({ source: 'css-import', gradient: parsedGradient, label });
}

async function handleUnsavedSaveAndLoad(): Promise<void> {
  unsavedError.value = null;
  const link = presetState.activePresetLink.value;
  if (link.source === 'user' && !presetState.isActiveSourceDeleted.value) {
    const res = await presetState.confirmLoadSaveAndProceed({ mode: 'overwrite' });
    if (!res.ok) {
      if (res.code === 'EXTERNAL_MODIFIED') {
        // OverwriteConflictDialog opens automatically with `forPendingLoad: true`
        return;
      }
      if (res.code === 'SOURCE_DELETED') {
        nameDialogState.value = {
          open: true,
          mode: 'save-before-load',
          initialName: buildDefaultSaveName(),
          targetPresetId: null,
          errorMessage: res.message,
          submitting: false,
        };
        return;
      }
      unsavedError.value = res.message;
    }
    return;
  }

  nameDialogState.value = {
    open: true,
    mode: 'save-before-load',
    initialName: buildDefaultSaveName(),
    targetPresetId: null,
    errorMessage: null,
    submitting: false,
  };
}

function handleUnsavedDiscardAndLoad(): void {
  unsavedError.value = null;
  presetState.confirmLoadDiscard();
}

function handleUnsavedCancel(): void {
  unsavedError.value = null;
  presetState.cancelPendingLoad();
}

function handleRequestDelete(preset: UserPreset): void {
  deleteDialogError.value = null;
  deleteDialogStaleReconfirm.value = false;
  deleteDialogTarget.value = cloneUserPreset(preset);
}

async function handleConfirmDelete(): Promise<void> {
  const target = deleteDialogTarget.value;
  if (!target) {
    return;
  }
  const res = await presetState.deletePreset(target.id, { expectedPreset: target });
  if (!res.ok) {
    if (res.code === 'EXTERNAL_MODIFIED' && res.externalPreset !== undefined) {
      deleteDialogTarget.value = cloneUserPreset(res.externalPreset);
      deleteDialogStaleReconfirm.value = true;
      deleteDialogError.value = null;
      return;
    }
    deleteDialogError.value = res.message;
    return;
  }
  deleteDialogTarget.value = null;
  deleteDialogStaleReconfirm.value = false;
  deleteDialogError.value = null;
}

async function handleDuplicatePreset(presetId: string): Promise<void> {
  await presetState.duplicatePreset(presetId);
}

async function handleToggleFavorite(presetId: string): Promise<void> {
  await presetState.toggleFavoritePreset(presetId);
}

function handleExportAllPresets(): void {
  presetState.exportUserPresets();
}

function handleExportSinglePreset(presetId: string): void {
  presetState.exportUserPresets([presetId]);
}

function handleExportDraftPreset(): void {
  presetState.exportCurrentDraftAsJson(buildDefaultSaveName());
}

function handleOpenRecoveryDialog(mode: StorageRecoveryMode): void {
  presetState.refreshFromStorage({ isExternal: false });
  recoveryDialogState.value = {
    open: true,
    mode,
    expectedSnapshot: presetState.storageSnapshot.value,
    staleConflictMessage: null,
    errorMessage: null,
  };
}

async function handleConfirmRecovery(): Promise<void> {
  const state = recoveryDialogState.value;
  if (!state) {
    return;
  }
  const res =
    state.mode === 'restore-backup'
      ? await presetState.confirmRestoreFromBackup(state.expectedSnapshot)
      : await presetState.confirmResetCorruptedStorage(state.expectedSnapshot);

  if (!res.ok) {
    if (res.code === 'STORAGE_CONFLICT') {
      recoveryDialogState.value = {
        ...state,
        expectedSnapshot: presetState.storageSnapshot.value,
        staleConflictMessage: res.message,
        errorMessage: null,
      };
      return;
    }
    recoveryDialogState.value = {
      ...state,
      errorMessage: res.message,
    };
    return;
  }

  recoveryDialogState.value = null;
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
              <ConicCanvasGuide
                v-else-if="gradient.kind === 'conic'"
                :stage-width="stageWidth"
                :stage-height="stageHeight"
                :preview-rect="slotPreviewRect"
                :gradient="gradient"
                :repeating="gradient.repeating"
                :conic-repeating-period="conicRepeatingPeriod"
                :color-stops="colorStops"
                :selected-stop-id="selectedStop?.id ?? null"
                :can-remove-stop="canRemoveStop"
                @update:center="handleConicCenterLiveUpdate"
                @commit:center="handleConicCenterLiveCommit"
                @cancel:center="handleConicCenterLiveCancel"
                @update:start-angle="handleConicStartAngleLiveUpdate"
                @commit:start-angle="handleConicStartAngleLiveCommit"
                @cancel:start-angle="handleConicStartAngleLiveCancel"
                @select:stop="handleSelectStop"
                @update:stop-position-value="handleStopPositionValueLiveUpdate"
                @commit:stop-position-value="handleStopPositionValueLiveCommit"
                @cancel:stop-position-value="handleStopPositionValueLiveCancel"
                @add:stop-at="handleAddStopAt"
                @remove:stop="handleRemoveStop"
              />
            </template>
          </GradientCanvas>
        </div>

        <div class="workspace-track">
          <StopTrack
            :kind="gradient.kind"
            :color-stops="colorStops"
            :selected-stop-id="selectedStop?.id ?? null"
            :horizontal-track-css="horizontalTrackCss"
            :track-fallback-reason="trackFallbackReason"
            :repeating="gradient.repeating"
            :repeating-period="repeatingPeriod"
            :conic-repeating-period="conicRepeatingPeriod"
            :can-remove-stop="canRemoveStop"
            :has-non-percent-stop="hasNonPercentStop"
            :has-omitted-stop-position="hasOmittedStopPosition"
            @select:stop="handleSelectStop"
            @update:stop-position="handleStopPositionLiveUpdate"
            @commit:stop-position="handleStopPositionLiveCommit"
            @cancel:stop-position="handleStopPositionLiveCancel"
            @update:stop-position-value="handleStopPositionValueLiveUpdate"
            @commit:stop-position-value="handleStopPositionValueLiveCommit"
            @cancel:stop-position-value="handleStopPositionValueLiveCancel"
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
          v-show="
            !isMobileViewport ||
            mobileTab === 'gradient' ||
            mobileTab === 'stops' ||
            mobileTab === 'color'
          "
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
                :conic-gradient="activeConicGradient"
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
                @update:conic-angle-live="handleConicStartAngleLiveUpdate"
                @commit:conic-angle-live="handleConicStartAngleLiveCommit"
                @cancel:conic-angle-live="handleConicStartAngleLiveCancel"
                @update:conic-angle-discrete="handleConicAngleDiscreteUpdate"
                @update:conic-angle-unit="handleConicAngleUnitChange"
                @update:conic-position-axis-percent="handleConicPositionAxisDiscreteUpdate"
                @reset:conic-position="handleConicPositionReset"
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
                :kind="gradient.kind"
                :all-stops="gradient.stops"
                :color-stops="colorStops"
                :selected-stop-id="selectedStop?.id ?? null"
                :can-remove-stop="canRemoveStop"
                @select:stop="handleSelectStop"
                @edit:stop-color="handleEditStopColor"
                @update:stop-position="handleStopPositionDiscreteUpdate"
                @update:stop-position-value="handleStopPositionValueDiscreteUpdate"
                @update:stop-unit="handleStopUnitChange"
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
            @open:css-import="cssImportOpen = true"
          />
          <p v-if="lastOperationError" class="operation-error" role="alert">
            {{ lastOperationError.code }}: {{ lastOperationError.message }}
          </p>
        </div>

        <aside
          v-show="!isMobileViewport || mobileTab === 'presets'"
          id="mobile-panel-presets"
          :role="isMobileViewport ? 'tabpanel' : undefined"
          :aria-labelledby="isMobileViewport ? 'mobile-tab-presets' : undefined"
          class="workspace-presets"
          aria-label="プリセットパネル"
        >
          <PresetPanel
            v-model:catalog-tab="presetState.catalogTab.value"
            v-model:search-query="presetState.searchQuery.value"
            v-model:kind-filter="presetState.kindFilter.value"
            v-model:favorites-only="presetState.favoritesOnly.value"
            v-model:sort-order="presetState.sortOrder.value"
            :builtin-presets="presetState.builtinPresets"
            :filtered-builtin-presets="presetState.filteredBuiltinPresets.value"
            :user-presets-count="presetState.userPresets.value.length"
            :filtered-user-presets="presetState.filteredUserPresets.value"
            :warnings-by-preset-id="presetState.warningsByPresetId.value"
            :active-preset-link="presetState.activePresetLink.value"
            :has-unsaved-changes="presetState.hasUnsavedChanges.value"
            :can-overwrite-active="presetState.canOverwriteActive.value"
            :is-active-source-deleted="presetState.isActiveSourceDeleted.value"
            :active-external-modification="presetState.activeExternalModification.value"
            :can-persist="presetState.canPersist.value"
            :storage-state="presetState.storageState.value"
            :last-write-error="presetState.lastWriteError.value"
            :external-sync-message="presetState.externalSyncMessage.value"
            :status-toast="presetState.statusToast.value"
            @save:new="handleOpenSaveNew"
            @save:overwrite="handleOverwriteActive"
            @save:as="handleOpenSaveAs"
            @open:css-import="cssImportOpen = true"
            @open:json-import="jsonImportOpen = true"
            @export:all="handleExportAllPresets"
            @export:single="handleExportSinglePreset"
            @load:builtin="handleLoadBuiltinPreset"
            @load:user="handleLoadUserPreset"
            @toggle:favorite="handleToggleFavorite"
            @duplicate:user="handleDuplicatePreset"
            @rename:user="handleOpenRename"
            @delete:user="handleRequestDelete"
            @request:restore-backup="handleOpenRecoveryDialog('restore-backup')"
            @request:reset-storage="handleOpenRecoveryDialog('reset-storage')"
            @download:raw="presetState.downloadRawStorageSnapshot($event)"
            @export:draft="handleExportDraftPreset"
            @refresh:storage="presetState.refreshFromStorage({ isExternal: false })"
            @dismiss:write-error="presetState.clearLastWriteError()"
            @dismiss:external-sync="presetState.dismissExternalSyncMessage()"
            @dismiss:toast="presetState.clearStatusToast()"
          />
        </aside>
      </main>

      <EditorFooter />

      <UiDialog
        :open="kindSwitchPrompt !== null"
        :title="kindSwitchDialogTitle"
        @update:open="handleKindSwitchDialogOpenChange"
      >
        <div
          v-if="kindSwitchPrompt"
          class="kind-switch-dialog"
          data-testid="kind-switch-confirm-dialog"
        >
          <p
            v-if="kindSwitchPrompt.isStaleReconfirm"
            class="kind-switch-dialog__stale"
            role="status"
            data-testid="kind-switch-stale-notice"
          >
            確認表示後にグラデーションが更新されたため、最新の変更内容で再確認が必要です。
          </p>
          <p class="kind-switch-dialog__summary" data-testid="kind-switch-summary">
            {{ kindSwitchPrompt.summary }}
          </p>
          <ul class="kind-switch-dialog__list" data-testid="kind-switch-impact-list">
            <li
              v-for="item in kindSwitchPrompt.items"
              :key="item.stopId"
              class="kind-switch-dialog__item"
              :data-testid="`kind-switch-impact-item-${item.stopId}`"
            >
              <span class="kind-switch-dialog__item-label">
                {{
                  item.stopKind === 'hint'
                    ? `Color Hint (${item.stopId})`
                    : `ストップ ${item.colorStopIndex ?? item.stopIndex + 1}`
                }}
              </span>
              <span class="kind-switch-dialog__item-diff">
                <code class="kind-switch-dialog__code">{{ item.beforeText }}</code>
                <span class="kind-switch-dialog__arrow" aria-hidden="true">→</span>
                <code
                  class="kind-switch-dialog__code"
                  :class="{
                    'kind-switch-dialog__code--danger': item.action === 'remove-hint',
                    'kind-switch-dialog__code--warn': item.action === 'omit-position',
                    'kind-switch-dialog__code--convert': item.action === 'convert-to-percent',
                  }"
                >
                  {{ item.afterText }}
                </code>
              </span>
            </li>
          </ul>
          <p class="kind-switch-dialog__note">
            キャンセルすると現在のグラデーション・選択状態・各種別のジオメトリをそのまま保持します。
          </p>
        </div>

        <template #footer>
          <div class="kind-switch-dialog__actions">
            <button
              type="button"
              class="kind-switch-dialog__btn kind-switch-dialog__btn--secondary"
              data-testid="kind-switch-cancel"
              @click="handleCancelKindSwitch"
            >
              キャンセル
            </button>
            <button
              type="button"
              class="kind-switch-dialog__btn kind-switch-dialog__btn--primary"
              data-testid="kind-switch-confirm"
              @click="handleConfirmKindSwitch"
            >
              {{ kindSwitchConfirmLabel }}
            </button>
          </div>
        </template>
      </UiDialog>

      <PresetNameDialog
        :open="nameDialogState.open"
        :mode="nameDialogState.mode"
        :initial-name="nameDialogState.initialName"
        :preview-gradient="
          nameDialogState.mode === 'rename' && nameDialogState.targetPresetId !== null
            ? (presetState.userPresets.value.find((p) => p.id === nameDialogState.targetPresetId)
                ?.gradient ?? gradient)
            : gradient
        "
        :error-message="nameDialogState.errorMessage"
        :submitting="nameDialogState.submitting"
        @update:open="handleNameDialogOpenChange"
        @submit="handleNameDialogSubmit"
      />

      <PresetDeleteDialog
        :open="deleteDialogTarget !== null"
        :preset="deleteDialogTarget"
        :is-active-preset="
          deleteDialogTarget !== null &&
          presetState.activePresetLink.value.source === 'user' &&
          presetState.activePresetLink.value.id === deleteDialogTarget.id
        "
        :stale-reconfirm="deleteDialogStaleReconfirm"
        :error-message="deleteDialogError"
        @update:open="
          (open) => {
            if (!open) {
              deleteDialogTarget = null;
              deleteDialogStaleReconfirm = false;
              deleteDialogError = null;
            }
          }
        "
        @confirm="handleConfirmDelete"
      />

      <UnsavedChangesDialog
        :open="
          presetState.pendingLoadRequest.value !== null &&
          !nameDialogState.open &&
          presetState.overwriteConflict.value === null
        "
        :target="presetState.pendingLoadRequest.value"
        :can-overwrite-directly="
          presetState.activePresetLink.value.source === 'user' &&
          !presetState.isActiveSourceDeleted.value
        "
        :active-preset-name="
          presetState.activePresetLink.value.source === 'user'
            ? presetState.activePresetLink.value.name
            : null
        "
        :error-message="unsavedError"
        @update:open="
          (open) => {
            if (!open) handleUnsavedCancel();
          }
        "
        @save-and-load="handleUnsavedSaveAndLoad"
        @discard-and-load="handleUnsavedDiscardAndLoad"
        @cancel="handleUnsavedCancel"
      />

      <OverwriteConflictDialog
        :conflict="presetState.overwriteConflict.value"
        :error-message="overwriteConflictError"
        @update:open="
          (open) => {
            if (!open) handleCancelOverwriteConflict();
          }
        "
        @confirm-overwrite="handleConfirmOverwriteConflict"
        @save-as-new="handleSaveAsFromOverwriteConflict"
        @cancel="handleCancelOverwriteConflict"
      />

      <PresetJsonImportDialog
        :open="jsonImportOpen"
        :can-persist="presetState.canPersist.value"
        :build-plan="presetState.createImportPlanForParsedPresets"
        :commit-import="presetState.commitJsonImport"
        @update:open="jsonImportOpen = $event"
      />

      <CssImportDialog
        :open="cssImportOpen"
        :can-persist="presetState.canPersist.value"
        :save-as-preset="presetState.saveGradientAsNewPreset"
        @update:open="cssImportOpen = $event"
        @open-in-editor="handleOpenCssGradientInEditor"
      />

      <StorageRecoveryDialog
        v-if="recoveryDialogState !== null"
        :open="recoveryDialogState.open"
        :mode="recoveryDialogState.mode"
        :storage-state="presetState.storageState.value"
        :stale-conflict-message="recoveryDialogState.staleConflictMessage"
        :error-message="recoveryDialogState.errorMessage"
        @update:open="
          (open) => {
            if (!open) recoveryDialogState = null;
          }
        "
        @confirm="handleConfirmRecovery"
        @download-raw="presetState.downloadRawStorageSnapshot($event)"
      />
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
  grid-template-columns: var(--preset-panel-width) minmax(0, 1fr) var(--inspector-width);
  grid-template-rows: auto auto 1fr;
  grid-template-areas:
    'presets canvas inspector'
    'presets track inspector'
    'presets css inspector';
  gap: var(--space-md);
  padding: var(--space-md) var(--space-lg) var(--space-lg);
  align-items: start;
  width: 100%;
  max-width: 1720px;
  margin: 0 auto;
}

.workspace-presets {
  grid-area: presets;
  min-width: 0;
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

.kind-switch-dialog {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.kind-switch-dialog__stale {
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-warning);
  background-color: var(--color-warning-subtle);
  color: var(--color-warning);
  font-size: var(--text-xs);
  line-height: 1.45;
}

.kind-switch-dialog__summary {
  margin: 0;
  font-size: var(--text-sm);
  line-height: 1.5;
  color: var(--color-text);
}

.kind-switch-dialog__list {
  margin: 0;
  padding: var(--space-sm);
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  max-height: 14rem;
  overflow-y: auto;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface-subtle);
}

.kind-switch-dialog__item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs) var(--space-sm);
  padding: var(--space-2xs) var(--space-xs);
  border-radius: var(--radius-xs);
  background-color: var(--color-surface);
  font-size: var(--text-xs);
}

.kind-switch-dialog__item-label {
  font-weight: 600;
  color: var(--color-text-subtle);
}

.kind-switch-dialog__item-diff {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  font-family: var(--font-mono);
}

.kind-switch-dialog__code {
  padding: 2px 6px;
  border-radius: var(--radius-xs);
  background-color: var(--color-surface-elevated);
  color: var(--color-text);
  font-family: var(--font-mono);
  font-size: 0.75rem;
}

.kind-switch-dialog__code--convert {
  background-color: var(--color-accent-subtle);
  color: var(--color-accent-hover);
}

.kind-switch-dialog__code--warn {
  background-color: var(--color-warning-subtle);
  color: var(--color-warning);
}

.kind-switch-dialog__code--danger {
  background-color: var(--color-danger-subtle);
  color: var(--color-danger);
}

.kind-switch-dialog__arrow {
  color: var(--color-text-muted);
}

.kind-switch-dialog__note {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-text-muted);
  line-height: 1.45;
}

.kind-switch-dialog__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-sm);
  width: 100%;
}

.kind-switch-dialog__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--size-touch-target);
  padding: 0 var(--space-md);
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--easing-standard),
    border-color var(--duration-fast) var(--easing-standard),
    color var(--duration-fast) var(--easing-standard);
}

.kind-switch-dialog__btn--secondary {
  border: 1px solid var(--color-border);
  background-color: var(--color-surface-elevated);
  color: var(--color-text);
}

.kind-switch-dialog__btn--secondary:hover {
  background-color: var(--color-surface-hover);
}

.kind-switch-dialog__btn--primary {
  border: 1px solid var(--color-accent);
  background-color: var(--color-accent);
  color: var(--color-text-on-accent);
}

.kind-switch-dialog__btn--primary:hover {
  background-color: var(--color-accent-hover);
  border-color: var(--color-accent-hover);
}

/* Tablet / intermediate width (640px - 1099px): vertical + 2-column inspector + presets */
@media (max-width: 1099px) {
  .workspace-grid {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto;
    grid-template-areas:
      'canvas'
      'track'
      'inspector'
      'css'
      'presets';
    padding: var(--space-md);
  }

  .workspace-inspector {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
  }
}

/* Mobile (<640px): Canvas + StopTrack on top, 5-tab panel below */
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
    grid-template-columns: repeat(5, minmax(0, 1fr));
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
  .workspace-css,
  .workspace-presets {
    width: 100%;
  }
}
</style>
