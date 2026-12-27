<script lang="ts">
export const client = 'only';
</script>

<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  angle,
  createColorStop,
  createConicGradient,
  createLinearGradient,
  createRadialGradient,
  gradientPosition,
  hsl,
  linearAngleDirection,
  percentage,
  positionValue,
  radialExtentSize,
  srgb,
  type Gradient,
  type RadialExtent,
  type RadialShape,
} from '@gradator/core';
import { isGradientSerializeSuccess, serializeGradient, type CssColorFormat } from '@gradator/css';
import { copyTextToClipboard } from '../src/clipboard.ts';

const props = withDefaults(
  defineProps<{
    mode?: 'linear' | 'radial' | 'conic' | 'repeating' | 'serialize';
    locale?: 'ja' | 'en';
  }>(),
  {
    mode: 'linear',
    locale: 'ja',
  },
);

const deg = ref<number>(props.mode === 'conic' ? 45 : 135);
const repeating = ref<boolean>(props.mode === 'repeating');
const midStopPercent = ref<number>(props.mode === 'repeating' ? 25 : 50);
const radialShape = ref<RadialShape>('ellipse');
const radialExtent = ref<RadialExtent>('farthest-corner');
const colorFormat = ref<CssColorFormat>('modern');
const usePrecision = ref<boolean>(false);
const copyState = ref<'idle' | 'copied' | 'failed'>('idle');
let copyTimer: ReturnType<typeof setTimeout> | null = null;

const text = computed(() =>
  props.locale === 'en'
    ? {
        heading:
          props.mode === 'radial'
            ? 'Interactive Demo: Radial Geometry'
            : props.mode === 'conic'
              ? 'Interactive Demo: Conic Starting Angle'
              : props.mode === 'repeating'
                ? 'Interactive Demo: Repeating Interval'
                : props.mode === 'serialize'
                  ? 'Interactive Demo: Serializer Options'
                  : 'Interactive Demo: Linear Direction & Stops',
        angle: 'Angle (deg)',
        midStop: props.mode === 'repeating' ? 'Period end (%)' : 'Middle stop (%)',
        repeating: 'repeating: true',
        shape: 'Shape',
        extent: 'Extent',
        colorFormat: 'Color format',
        roundPrecision: 'precision: 0 (round decimals)',
        copy: 'Copy CSS',
        copied: 'Copied',
        copyFailed: 'Copy failed. Select the text manually.',
      }
    : {
        heading:
          props.mode === 'radial'
            ? 'インタラクティブデモ：Radial ジオメトリ'
            : props.mode === 'conic'
              ? 'インタラクティブデモ：Conic 開始角度'
              : props.mode === 'repeating'
                ? 'インタラクティブデモ：Repeating 繰り返し周期'
                : props.mode === 'serialize'
                  ? 'インタラクティブデモ：Serializer 出力オプション'
                  : 'インタラクティブデモ：Linear 角度・Stop 位置',
        angle: '角度 (deg)',
        midStop: props.mode === 'repeating' ? '繰り返し周期終端 (%)' : '中間 Stop 位置 (%)',
        repeating: 'repeating: true',
        shape: '形状 (shape)',
        extent: '広がり (extent)',
        colorFormat: '色形式 (colorFormat)',
        roundPrecision: 'precision: 0（小数丸め）',
        copy: 'CSS をコピー',
        copied: 'コピー済み',
        copyFailed: 'コピーに失敗しました。テキストを手動選択してください。',
      },
);

const gradient = computed<Gradient>(() => {
  if (props.mode === 'radial') {
    return createRadialGradient({
      id: 'demo-radial',
      repeating: repeating.value,
      shape: radialShape.value,
      size: radialExtentSize(radialExtent.value),
      position: gradientPosition(positionValue(percentage(50)), positionValue(percentage(50))),
      stops: [
        createColorStop({ id: 'r1', color: srgb(56, 189, 248), position: percentage(0) }),
        createColorStop({
          id: 'r2',
          color: srgb(129, 140, 248),
          position: percentage(midStopPercent.value),
        }),
        createColorStop({ id: 'r3', color: srgb(23, 25, 30), position: percentage(100) }),
      ],
    });
  }

  if (props.mode === 'conic') {
    return createConicGradient({
      id: 'demo-conic',
      repeating: repeating.value,
      angle: angle(deg.value, 'deg'),
      position: gradientPosition(positionValue(percentage(50)), positionValue(percentage(50))),
      stops: [
        createColorStop({ id: 'c1', color: srgb(56, 189, 248), position: percentage(0) }),
        createColorStop({
          id: 'c2',
          color: srgb(129, 140, 248),
          position: percentage(midStopPercent.value),
        }),
        createColorStop({ id: 'c3', color: srgb(236, 72, 153), position: percentage(100) }),
      ],
    });
  }

  if (props.mode === 'repeating') {
    return createLinearGradient({
      id: 'demo-repeating',
      repeating: repeating.value,
      direction: linearAngleDirection(angle(deg.value, 'deg')),
      stops: [
        createColorStop({ id: 'rp1', color: srgb(99, 102, 241), position: percentage(0) }),
        createColorStop({
          id: 'rp2',
          color: srgb(99, 102, 241),
          position: percentage(Math.max(4, Math.round(midStopPercent.value / 2))),
        }),
        createColorStop({
          id: 'rp3',
          color: srgb(35, 38, 44),
          position: percentage(Math.max(4, Math.round(midStopPercent.value / 2))),
        }),
        createColorStop({
          id: 'rp4',
          color: srgb(35, 38, 44),
          position: percentage(Math.max(8, midStopPercent.value)),
        }),
      ],
    });
  }

  return createLinearGradient({
    id: 'demo-linear',
    repeating: repeating.value,
    direction: linearAngleDirection(
      angle(props.mode === 'serialize' ? deg.value + 0.25 : deg.value, 'deg'),
    ),
    stops: [
      createColorStop({
        id: 'l1',
        color: srgb(56, 189, 248, props.mode === 'serialize' ? 0.85 : 1),
        position: percentage(0),
      }),
      createColorStop({
        id: 'l2',
        color: hsl(239, 89, 74, props.mode === 'serialize' ? 0.75 : 1),
        position: percentage(midStopPercent.value),
      }),
      createColorStop({ id: 'l3', color: srgb(236, 72, 153), position: percentage(100) }),
    ],
  });
});

const serializedCss = computed(() => {
  const out = serializeGradient(gradient.value, {
    colorFormat: colorFormat.value,
    precision: usePrecision.value ? 0 : null,
  });
  return isGradientSerializeSuccess(out) ? out.css : '';
});

async function copyCss(): Promise<void> {
  if (!serializedCss.value) {
    return;
  }
  const ok = await copyTextToClipboard(serializedCss.value);
  copyState.value = ok ? 'copied' : 'failed';
  if (copyTimer) {
    clearTimeout(copyTimer);
  }
  copyTimer = setTimeout(() => {
    copyState.value = 'idle';
  }, 2200);
}
</script>

<template>
  <div class="g2-demo" :data-testid="`param-demo-${props.mode}`">
    <div class="g2-demo-head">
      <strong class="g2-demo-title">{{ text.heading }}</strong>
      <button
        type="button"
        class="g2-demo-copy"
        data-testid="param-demo-copy-btn"
        :data-copy-state="copyState"
        @click="copyCss"
      >
        {{ copyState === 'copied' ? text.copied : text.copy }}
      </button>
    </div>

    <p
      v-if="copyState === 'failed'"
      class="g2-demo-copy-error"
      role="status"
      aria-live="polite"
      data-testid="param-demo-copy-error"
    >
      {{ text.copyFailed }}
    </p>

    <div class="g2-demo-preview g2-checkerboard">
      <div class="g2-demo-fill" :style="{ backgroundImage: serializedCss }" />
    </div>

    <div class="g2-demo-controls">
      <label v-if="props.mode !== 'radial'" class="g2-demo-control">
        <span>{{ text.angle }}: <code>{{ deg }}deg</code></span>
        <input v-model.number="deg" type="range" min="0" max="360" step="1" />
      </label>

      <label v-if="props.mode !== 'serialize'" class="g2-demo-control">
        <span>{{ text.midStop }}: <code>{{ midStopPercent }}%</code></span>
        <input
          v-model.number="midStopPercent"
          type="range"
          :min="props.mode === 'repeating' ? 10 : 10"
          :max="props.mode === 'repeating' ? 50 : 90"
          step="1"
        />
      </label>

      <template v-if="props.mode === 'radial'">
        <label class="g2-demo-control">
          <span>{{ text.shape }}</span>
          <select v-model="radialShape" class="g2-demo-select">
            <option value="ellipse">ellipse</option>
            <option value="circle">circle</option>
          </select>
        </label>
        <label class="g2-demo-control">
          <span>{{ text.extent }}</span>
          <select v-model="radialExtent" class="g2-demo-select">
            <option value="farthest-corner">farthest-corner</option>
            <option value="closest-corner">closest-corner</option>
            <option value="farthest-side">farthest-side</option>
            <option value="closest-side">closest-side</option>
          </select>
        </label>
      </template>

      <template v-if="props.mode === 'serialize'">
        <label class="g2-demo-control">
          <span>{{ text.colorFormat }}</span>
          <select v-model="colorFormat" class="g2-demo-select">
            <option value="modern">modern</option>
            <option value="legacy">legacy</option>
          </select>
        </label>
        <label class="g2-demo-check">
          <input v-model="usePrecision" type="checkbox" />
          <span>{{ text.roundPrecision }}</span>
        </label>
      </template>

      <label v-if="props.mode !== 'serialize'" class="g2-demo-check">
        <input v-model="repeating" type="checkbox" />
        <span>{{ text.repeating }}</span>
      </label>
    </div>

    <pre class="g2-demo-code"><code>{{ serializedCss }}</code></pre>
  </div>
</template>

<style scoped>
.g2-demo {
  border: 1px solid var(--g2-border);
  border-radius: 10px;
  background: var(--g2-surface-subtle);
  color: var(--g2-text);
  padding: 0.875rem;
  margin: 1rem 0;
}

.g2-demo-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.625rem;
}

.g2-demo-title {
  font-size: 0.9375rem;
}

.g2-demo-copy {
  min-height: 36px;
  padding: 0.3rem 0.75rem;
  border-radius: 6px;
  border: 1px solid var(--g2-border-strong);
  background: var(--g2-control);
  color: var(--g2-text);
  font-size: 0.8125rem;
  cursor: pointer;
}

.g2-demo-copy-error {
  margin: 0 0 0.625rem;
  font-size: 0.8125rem;
  color: var(--g2-danger);
}

.g2-demo-preview {
  height: 112px;
  border-radius: 6px;
  border: 1px solid var(--g2-border);
  overflow: hidden;
  margin-bottom: 0.75rem;
}

.g2-demo-fill {
  width: 100%;
  height: 100%;
}

.g2-demo-controls {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 0.625rem;
  margin-bottom: 0.75rem;
}

.g2-demo-control {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.8125rem;
  color: var(--g2-text-muted);
}

.g2-demo-select {
  min-height: 40px;
  border-radius: 6px;
  border: 1px solid var(--g2-border);
  background: var(--g2-surface);
  color: var(--g2-text);
  padding: 0.35rem 0.5rem;
}

.g2-demo-check {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 40px;
  font-size: 0.875rem;
  cursor: pointer;
}

.g2-demo-code {
  margin: 0;
  padding: 0.625rem;
  border-radius: 6px;
  background: var(--blume-code-background);
  font-family: var(--blume-font-mono);
  font-size: 0.8125rem;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
