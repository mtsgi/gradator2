<script setup lang="ts">
import {
  BookOpen,
  ChevronDown,
  CircleHelp,
  Code2,
  Compass,
  ExternalLink,
  FlaskConical,
  GitCommitHorizontal,
} from '@lucide/vue';
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from 'reka-ui';
import type { Component } from 'vue';
import {
  EDITOR_BUILD_INFO,
  EDITOR_BUILD_SUMMARY,
  EDITOR_DOCS_LINKS,
} from '../../lib/site-links.ts';
import UiDropdownMenu from '../ui/UiDropdownMenu.vue';

interface HelpMenuItem {
  readonly id: string;
  readonly label: string;
  readonly href: string;
  readonly icon: Component;
  readonly testId: string;
}

const HELP_DOC_ITEMS: readonly HelpMenuItem[] = [
  {
    id: 'docs',
    label: 'Documentation',
    href: EDITOR_DOCS_LINKS.documentation,
    icon: BookOpen,
    testId: 'help-menu-docs',
  },
  {
    id: 'editor-guide',
    label: 'Editor Guide',
    href: EDITOR_DOCS_LINKS.editorGuide,
    icon: Compass,
    testId: 'help-menu-editor-guide',
  },
  {
    id: 'api-reference',
    label: 'API Reference',
    href: EDITOR_DOCS_LINKS.apiReference,
    icon: Code2,
    testId: 'help-menu-api-reference',
  },
  {
    id: 'playground',
    label: 'Playground',
    href: EDITOR_DOCS_LINKS.playground,
    icon: FlaskConical,
    testId: 'help-menu-playground',
  },
];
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

    <nav class="editor-header__nav" aria-label="ドキュメントと外部リンク">
      <slot name="nav-extra" />

      <a
        :href="EDITOR_DOCS_LINKS.documentation"
        target="_blank"
        rel="noopener noreferrer"
        class="editor-header__action editor-header__action--docs"
        aria-label="ドキュメントを新しいタブで開く (Docs)"
        title="Docs (新しいタブで開く)"
        data-testid="header-docs-link"
      >
        <BookOpen :size="16" class="ui-icon" aria-hidden="true" />
        <span class="editor-header__label">Docs</span>
        <ExternalLink :size="13" class="ui-icon editor-header__external-icon" aria-hidden="true" />
      </a>

      <UiDropdownMenu
        align="end"
        content-label="ヘルプとドキュメント"
        content-test-id="header-help-menu"
      >
        <template #trigger>
          <button
            type="button"
            class="editor-header__action editor-header__action--button"
            aria-label="ヘルプメニューを開く"
            title="ヘルプ・ドキュメント"
            data-testid="header-help-trigger"
          >
            <CircleHelp :size="16" class="ui-icon" aria-hidden="true" />
            <span class="editor-header__label">ヘルプ</span>
            <ChevronDown :size="14" class="ui-icon editor-header__chevron" aria-hidden="true" />
          </button>
        </template>

        <DropdownMenuLabel class="ui-dropdown__label">ドキュメント</DropdownMenuLabel>

        <DropdownMenuItem v-for="item in HELP_DOC_ITEMS" :key="item.id" as-child>
          <a
            :href="item.href"
            target="_blank"
            rel="noopener noreferrer"
            class="ui-dropdown__item"
            :data-testid="item.testId"
          >
            <span class="ui-dropdown__item-main">
              <component :is="item.icon" :size="15" class="ui-icon" aria-hidden="true" />
              <span>{{ item.label }}</span>
            </span>
            <ExternalLink
              :size="13"
              class="ui-icon ui-dropdown__item-external"
              aria-hidden="true"
            />
          </a>
        </DropdownMenuItem>

        <DropdownMenuSeparator class="ui-dropdown__separator" />

        <DropdownMenuItem as-child>
          <a
            :href="EDITOR_DOCS_LINKS.githubRepo"
            target="_blank"
            rel="noopener noreferrer"
            class="ui-dropdown__item"
            data-testid="help-menu-github"
          >
            <span class="ui-dropdown__item-main">
              <ExternalLink :size="15" class="ui-icon" aria-hidden="true" />
              <span>GitHub Repository</span>
            </span>
            <ExternalLink
              :size="13"
              class="ui-icon ui-dropdown__item-external"
              aria-hidden="true"
            />
          </a>
        </DropdownMenuItem>

        <DropdownMenuSeparator class="ui-dropdown__separator" />

        <div class="help-build-meta" data-testid="help-menu-build-info">
          <div class="help-build-meta__versions">
            <span>{{ EDITOR_BUILD_SUMMARY.coreVersion }}</span>
            <span>{{ EDITOR_BUILD_SUMMARY.cssVersion }}</span>
          </div>
          <div class="help-build-meta__status">
            <span>{{ EDITOR_BUILD_SUMMARY.devNotice }}</span>
            <span>{{ EDITOR_BUILD_SUMMARY.publishModeLabel }}</span>
          </div>
          <DropdownMenuItem as-child>
            <a
              :href="EDITOR_BUILD_INFO.commitUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="help-build-meta__commit"
              data-testid="help-menu-commit-link"
            >
              <GitCommitHorizontal :size="14" class="ui-icon" aria-hidden="true" />
              <span>commit {{ EDITOR_BUILD_SUMMARY.shortCommitTag }}</span>
              <ExternalLink :size="12" class="ui-icon" aria-hidden="true" />
            </a>
          </DropdownMenuItem>
        </div>
      </UiDropdownMenu>

      <a
        :href="EDITOR_DOCS_LINKS.githubRepo"
        target="_blank"
        rel="noopener noreferrer"
        class="editor-header__action"
        aria-label="GitHub リポジトリを新しいタブで開く"
        title="GitHub Repository (新しいタブで開く)"
        data-testid="header-github-link"
      >
        <span class="editor-header__label">GitHub</span>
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
  gap: var(--space-sm);
  height: var(--header-height);
  padding: 0 var(--space-lg);
  background-color: var(--color-bg);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
  min-width: 0;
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
  gap: var(--space-xs);
  min-width: 0;
  flex-shrink: 0;
}

.editor-header__action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-xs);
  min-height: var(--size-control-sm);
  padding: 0 var(--space-sm);
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background-color: transparent;
  color: var(--color-text-muted);
  font-family: inherit;
  font-size: var(--text-sm);
  font-weight: 500;
  text-decoration: none;
  cursor: pointer;
  white-space: nowrap;
  transition:
    color var(--duration-fast) var(--easing-standard),
    background-color var(--duration-fast) var(--easing-standard),
    border-color var(--duration-fast) var(--easing-standard);
}

.editor-header__action:hover {
  color: var(--color-text);
  background-color: var(--color-control);
}

.editor-header__action--docs {
  border-color: var(--color-border);
  background-color: var(--color-surface);
  color: var(--color-text);
}

.editor-header__action--docs:hover {
  border-color: var(--color-border-strong);
  background-color: var(--color-control);
}

.editor-header__action--button[data-state='open'] {
  background-color: var(--color-control);
  color: var(--color-text);
}

.editor-header__external-icon,
.editor-header__chevron {
  color: var(--color-text-muted);
}

.help-build-meta {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  padding: var(--space-xs) var(--space-sm);
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.help-build-meta__versions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
  font-family: var(--font-mono);
  color: var(--color-text-subtle);
}

.help-build-meta__status {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--space-xs);
}

.help-build-meta__commit {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  margin-top: var(--space-2xs);
  padding: var(--space-2xs) var(--space-xs);
  border-radius: var(--radius-xs);
  color: var(--color-accent);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  text-decoration: none;
  outline: none;
}

.help-build-meta__commit[data-highlighted],
.help-build-meta__commit:hover,
.help-build-meta__commit:focus-visible {
  background-color: var(--color-accent-subtle);
  color: var(--color-accent-hover);
}

@media (max-width: 639px) {
  .editor-header {
    padding: 0 var(--space-md);
  }

  .editor-header__label,
  .editor-header__external-icon,
  .editor-header__chevron {
    display: none;
  }

  .editor-header__action {
    min-width: var(--size-touch-target);
    min-height: var(--size-touch-target);
    padding: 0;
  }
}

@media (pointer: coarse) {
  .editor-header__action {
    min-height: var(--size-touch-target);
  }
}
</style>
