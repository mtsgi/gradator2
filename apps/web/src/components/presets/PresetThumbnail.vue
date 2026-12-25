<script setup lang="ts">
import type { Gradient } from '@gradator/core';
import { serializeGradient } from '@gradator/css';
import { TriangleAlert } from '@lucide/vue';
import { computed } from 'vue';

interface PresetThumbnailProps {
  gradient: Gradient;
  size?: 'sm' | 'md' | 'lg';
}

const props = withDefaults(defineProps<PresetThumbnailProps>(), {
  size: 'md',
});

const serialized = computed(() => serializeGradient(props.gradient));

const cssImage = computed(() => (serialized.value.ok ? serialized.value.css : null));

const fallbackReason = computed(() =>
  serialized.value.ok
    ? null
    : (serialized.value.errors[0]?.message ?? 'サムネイルを描画できません'),
);
</script>

<template>
  <div
    class="preset-thumb checkerboard-bg"
    :class="`preset-thumb--${size}`"
    data-testid="preset-thumbnail"
  >
    <div
      v-if="cssImage !== null"
      class="preset-thumb__fill"
      :style="{ backgroundImage: cssImage }"
      data-testid="preset-thumbnail-fill"
    />
    <div
      v-else
      class="preset-thumb__fallback"
      role="img"
      :aria-label="fallbackReason ?? '描画不可'"
      :title="fallbackReason ?? undefined"
      data-testid="preset-thumbnail-fallback"
    >
      <TriangleAlert :size="16" class="ui-icon" aria-hidden="true" />
      <span class="preset-thumb__fallback-text">描画不可</span>
    </div>
  </div>
</template>

<style scoped>
.preset-thumb {
  position: relative;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  overflow: hidden;
  flex-shrink: 0;
}

.preset-thumb--sm {
  width: 2.75rem;
  height: 2rem;
}

.preset-thumb--md {
  width: 100%;
  height: 3.5rem;
}

.preset-thumb--lg {
  width: 100%;
  height: 5.5rem;
}

.preset-thumb__fill {
  position: absolute;
  inset: 0;
}

.preset-thumb__fallback {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2xs);
  padding: var(--space-2xs);
  background-color: var(--color-surface-subtle);
  color: var(--color-warning);
  font-size: var(--text-xs);
  font-weight: 600;
}

.preset-thumb__fallback-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
