<script setup lang="ts">
import { ExternalLink } from '@lucide/vue';

const GITHUB_REPO_URL = 'https://github.com/mtsgi/gradator2';
</script>

<template>
  <header class="editor-header">
    <div class="editor-header__brand">
      <svg
        class="editor-header__mark"
        viewBox="0 0 24 24"
        width="22"
        height="22"
        aria-hidden="true"
      >
        <rect
          x="2"
          y="2"
          width="20"
          height="20"
          rx="4"
          fill="#23262c"
          stroke="#4e5361"
          stroke-width="1.5"
        />
        <line
          x1="6"
          y1="6"
          x2="18"
          y2="18"
          stroke="#818cf8"
          stroke-width="2"
          stroke-linecap="round"
        />
        <rect x="4.5" y="4.5" width="4" height="4" rx="1" fill="#38bdf8" />
        <circle cx="18" cy="18" r="2.5" fill="#e8eaf0" />
      </svg>
      <h1 class="editor-header__title">Gradator 2</h1>
    </div>

    <nav class="editor-header__nav" aria-label="外部リンク">
      <slot name="nav-extra" />
      <a
        :href="GITHUB_REPO_URL"
        target="_blank"
        rel="noopener noreferrer"
        class="editor-header__link"
        aria-label="GitHub リポジトリを新しいタブで開く"
      >
        <span>GitHub</span>
        <ExternalLink :size="15" class="ui-icon" aria-hidden="true" />
      </a>
    </nav>
  </header>
</template>

<style scoped>
.editor-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-md);
  height: var(--header-height);
  padding: 0 var(--space-lg);
  background-color: var(--color-bg);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}

.editor-header__brand {
  display: inline-flex;
  align-items: center;
  gap: var(--space-sm);
  min-width: 0;
}

.editor-header__mark {
  flex-shrink: 0;
}

.editor-header__title {
  margin: 0;
  font-size: var(--text-base);
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--color-text);
  white-space: nowrap;
}

.editor-header__nav {
  display: inline-flex;
  align-items: center;
  gap: var(--space-sm);
}

.editor-header__link {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  min-height: var(--size-control-sm);
  padding: 0 var(--space-sm);
  border-radius: var(--radius-sm);
  color: var(--color-text-muted);
  font-size: var(--text-sm);
  font-weight: 500;
  text-decoration: none;
  transition:
    color var(--duration-fast) var(--easing-standard),
    background-color var(--duration-fast) var(--easing-standard);
}

.editor-header__link:hover {
  color: var(--color-text);
  background-color: var(--color-control);
}

@media (max-width: 639px) {
  .editor-header {
    padding: 0 var(--space-md);
  }
}

@media (pointer: coarse) {
  .editor-header__link {
    min-height: var(--size-touch-target);
  }
}
</style>
