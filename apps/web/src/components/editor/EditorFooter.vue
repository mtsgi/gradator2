<script setup lang="ts">
import { BookOpen, ExternalLink, GitCommitHorizontal } from '@lucide/vue';
import {
  EDITOR_BUILD_INFO,
  EDITOR_BUILD_SUMMARY,
  EDITOR_DOCS_LINKS,
} from '../../lib/site-links.ts';
</script>

<template>
  <footer class="editor-footer" data-testid="editor-footer">
    <div class="editor-footer__inner">
      <div class="editor-footer__meta">
        <span class="editor-footer__pkg" data-testid="editor-footer-versions">
          {{ EDITOR_BUILD_SUMMARY.coreVersion }} · {{ EDITOR_BUILD_SUMMARY.cssVersion }}
        </span>
        <span class="editor-footer__badge" data-testid="editor-footer-dev-notice">
          {{ EDITOR_BUILD_SUMMARY.devNotice }}
        </span>
        <span class="editor-footer__mode" data-testid="editor-footer-mode">
          {{ EDITOR_BUILD_SUMMARY.publishModeLabel }}
        </span>
      </div>

      <div class="editor-footer__links">
        <a
          :href="EDITOR_BUILD_INFO.commitUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="editor-footer__link editor-footer__link--mono"
          :aria-label="`ビルド対象コミット ${EDITOR_BUILD_SUMMARY.shortCommitTag} の詳細を新しいタブで開く`"
          data-testid="editor-footer-commit-link"
        >
          <GitCommitHorizontal :size="14" class="ui-icon" aria-hidden="true" />
          <span>{{ EDITOR_BUILD_SUMMARY.shortCommitTag }}</span>
          <ExternalLink :size="12" class="ui-icon" aria-hidden="true" />
        </a>

        <a
          :href="EDITOR_DOCS_LINKS.documentation"
          target="_blank"
          rel="noopener noreferrer"
          class="editor-footer__link"
          data-testid="editor-footer-docs-link"
        >
          <BookOpen :size="14" class="ui-icon" aria-hidden="true" />
          <span>Docs</span>
          <ExternalLink :size="12" class="ui-icon" aria-hidden="true" />
        </a>
      </div>
    </div>
  </footer>
</template>

<style scoped>
.editor-footer {
  border-top: 1px solid var(--color-border);
  background-color: var(--color-bg);
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  flex-shrink: 0;
}

.editor-footer__inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs) var(--space-md);
  max-width: 1720px;
  margin: 0 auto;
  padding: var(--space-xs) var(--space-lg);
}

.editor-footer__meta,
.editor-footer__links {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-xs) var(--space-sm);
  min-width: 0;
}

.editor-footer__pkg {
  font-family: var(--font-mono);
  color: var(--color-text-subtle);
}

.editor-footer__badge {
  padding: 1px var(--space-xs);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-xs);
  background-color: var(--color-surface-subtle);
  color: var(--color-warning);
}

.editor-footer__mode {
  color: var(--color-text-muted);
}

.editor-footer__link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 1.75rem;
  padding: 0 var(--space-xs);
  border-radius: var(--radius-xs);
  color: var(--color-text-muted);
  text-decoration: none;
  transition:
    color var(--duration-fast) var(--easing-standard),
    background-color var(--duration-fast) var(--easing-standard);
}

.editor-footer__link:hover {
  background-color: var(--color-control);
  color: var(--color-text);
}

.editor-footer__link--mono {
  font-family: var(--font-mono);
  color: var(--color-accent);
}

.editor-footer__link--mono:hover {
  background-color: var(--color-accent-subtle);
  color: var(--color-accent-hover);
}

@media (max-width: 639px) {
  .editor-footer__inner {
    padding: var(--space-xs) var(--space-md);
  }
}
</style>
