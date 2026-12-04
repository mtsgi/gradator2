<script setup lang="ts">
import { Eye, EyeOff } from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  CANVAS_ANGLE_HANDLE_OFFSET,
  CANVAS_ASPECT_RATIOS,
  CANVAS_STAGE_EDGE_PADDING,
  computeCanvasPreviewRect,
  type CanvasAspectRatio,
  type Rect2D,
} from '../../lib/linear-geometry.ts';

interface GradientCanvasProps {
  serializedCss: string | null;
  aspectRatio: CanvasAspectRatio;
  showGuide: boolean;
}

const props = defineProps<GradientCanvasProps>();

const emit = defineEmits<{
  'update:aspectRatio': [ratio: CanvasAspectRatio];
  'update:showGuide': [show: boolean];
  'update:previewRect': [rect: Rect2D];
}>();

const stageRef = ref<HTMLElement | null>(null);
const stageWidth = ref(0);
const stageHeight = ref(0);

let resizeObserver: ResizeObserver | null = null;

function syncStageSize(): void {
  const el = stageRef.value;
  if (!el) {
    return;
  }
  const rect = el.getBoundingClientRect();
  stageWidth.value = rect.width;
  stageHeight.value = rect.height;
}

onMounted(() => {
  syncStageSize();
  if (typeof ResizeObserver !== 'undefined' && stageRef.value) {
    resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) {
        return;
      }
      stageWidth.value = entry.contentRect.width;
      stageHeight.value = entry.contentRect.height;
    });
    resizeObserver.observe(stageRef.value);
  }
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
});

const angleHandleOffset = computed(() => CANVAS_ANGLE_HANDLE_OFFSET);
const edgePadding = computed(() => CANVAS_STAGE_EDGE_PADDING);

const previewRect = computed<Rect2D>(() =>
  computeCanvasPreviewRect(stageWidth.value, stageHeight.value, props.aspectRatio, {
    angleHandleOffset: angleHandleOffset.value,
    edgePadding: edgePadding.value,
  }),
);

watch(
  previewRect,
  (nextRect) => {
    emit('update:previewRect', nextRect);
  },
  { immediate: true },
);

const previewBoxStyle = computed(() => ({
  left: `${previewRect.value.x}px`,
  top: `${previewRect.value.y}px`,
  width: `${previewRect.value.width}px`,
  height: `${previewRect.value.height}px`,
}));

const previewFillStyle = computed(() => ({
  backgroundImage: props.serializedCss ?? 'none',
}));
</script>

<template>
  <section class="gradient-canvas" aria-label="Interactive Canvas">
    <div class="gradient-canvas__bar">
      <div class="gradient-canvas__ratios" role="group" aria-label="プレビュー比率">
        <button
          v-for="ratio in CANVAS_ASPECT_RATIOS"
          :key="ratio"
          type="button"
          class="gradient-canvas__ratio-btn"
          :aria-pressed="aspectRatio === ratio"
          :data-testid="`canvas-ratio-${ratio}`"
          @click="emit('update:aspectRatio', ratio)"
        >
          {{ ratio }}
        </button>
      </div>

      <button
        type="button"
        class="gradient-canvas__guide-btn"
        :aria-pressed="showGuide"
        aria-label="編集ガイドの表示切替"
        data-testid="canvas-guide-toggle"
        @click="emit('update:showGuide', !showGuide)"
      >
        <Eye v-if="showGuide" :size="16" class="ui-icon" aria-hidden="true" />
        <EyeOff v-else :size="16" class="ui-icon" aria-hidden="true" />
        <span>ガイド: {{ showGuide ? '表示' : '非表示' }}</span>
      </button>
    </div>

    <div ref="stageRef" class="gradient-canvas__stage" data-testid="canvas-stage">
      <div
        v-if="previewRect.width > 0 && previewRect.height > 0"
        class="gradient-canvas__preview checkerboard-bg"
        :style="previewBoxStyle"
        data-testid="gradient-preview-box"
      >
        <div
          class="gradient-canvas__fill"
          :style="previewFillStyle"
          data-testid="gradient-preview"
        />
      </div>

      <slot
        v-if="showGuide && previewRect.width > 0 && previewRect.height > 0"
        name="guide"
        :stage-width="stageWidth"
        :stage-height="stageHeight"
        :preview-rect="previewRect"
        :angle-handle-offset="angleHandleOffset"
      />
    </div>
  </section>
</template>

<style scoped>
.gradient-canvas {
  display: flex;
  flex-direction: column;
  background-color: var(--color-canvas);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  overflow: hidden;
  min-width: 0;
}

.gradient-canvas__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  padding: var(--space-xs) var(--space-md);
  background-color: var(--color-surface-subtle);
  border-bottom: 1px solid var(--color-border);
}

.gradient-canvas__ratios {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
}

.gradient-canvas__ratio-btn {
  min-height: 1.75rem;
  padding: 0 var(--space-sm);
  border: 0;
  border-radius: var(--radius-xs);
  background-color: transparent;
  color: var(--color-text-muted);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  font-weight: 500;
  cursor: pointer;
}

.gradient-canvas__ratio-btn:hover {
  color: var(--color-text);
}

.gradient-canvas__ratio-btn[aria-pressed='true'] {
  background-color: var(--color-control);
  color: var(--color-text);
}

.gradient-canvas__guide-btn {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  min-height: 1.75rem;
  padding: 0 var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}

.gradient-canvas__guide-btn[aria-pressed='true'] {
  background-color: var(--color-accent-subtle);
  border-color: var(--color-accent);
  color: var(--color-accent-hover);
}

.gradient-canvas__stage {
  position: relative;
  width: 100%;
  height: clamp(300px, 46vh, 480px);
  background-color: var(--color-canvas);
  overflow: hidden;
}

.gradient-canvas__preview {
  position: absolute;
  border: 1px solid rgb(255 255 255 / 0.14);
  border-radius: var(--radius-xs);
  overflow: hidden;
}

.gradient-canvas__fill {
  position: absolute;
  inset: 0;
}

@media (max-width: 639px) {
  .gradient-canvas__bar {
    padding: var(--space-xs) var(--space-sm);
  }

  .gradient-canvas__stage {
    height: 280px;
  }
}

@media (pointer: coarse) {
  .gradient-canvas__ratio-btn,
  .gradient-canvas__guide-btn {
    min-height: var(--size-touch-target);
  }
}
</style>
