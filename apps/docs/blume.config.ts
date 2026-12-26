import { defineConfig } from 'blume';

const DEFAULT_SITE = 'https://mtsgi.github.io';
const DEFAULT_BASE = '/gradator2/docs';

function resolveDocsBase(raw: string | undefined): string {
  const value = raw?.trim();
  if (!value || value === '/') {
    return '/';
  }
  const withLeading = value.startsWith('/') ? value : `/${value}`;
  return withLeading.endsWith('/') ? withLeading.slice(0, -1) : withLeading;
}

export default defineConfig({
  title: 'Gradator 2 Docs',
  description:
    'Gradator 2 documentation for @gradator/core, @gradator/css, and the interactive CSS gradient editor.',
  logo: {
    image: '/logo-mark.svg',
    text: 'Gradator 2',
  },
  content: {
    root: 'content',
  },
  deployment: {
    site: process.env.GRADATOR_DOCS_SITE?.trim() || DEFAULT_SITE,
    base: resolveDocsBase(process.env.GRADATOR_DOCS_BASE ?? DEFAULT_BASE),
  },
  // Versioning (Q10): currently publishing latest (v0.1.0 dev) only.
  // Future multi-version docs can enable Blume's `versions` block without changing the content tree.
  i18n: {
    defaultLocale: 'ja',
    fallbackLocale: null,
    locales: [
      { code: 'ja', label: '日本語' },
      { code: 'en', label: 'English' },
    ],
  },
  banner: {
    id: 'gradator2-dev-0-1-0',
    dismissible: false,
    content: {
      ja: '開発版ドキュメント（@gradator/core@0.1.0 / @gradator/css@0.1.0）— npm 未公開のため現在はリポジトリのワークスペースから利用できます。',
      en: 'Development docs (@gradator/core@0.1.0 / @gradator/css@0.1.0) — packages are not yet published to npm; use them from the repository workspace.',
    },
    link: {
      href: '/compatibility',
      text: {
        ja: '公開状況・対応範囲',
        en: 'Availability & Compatibility',
      },
    },
  },
  theme: {
    accent: {
      light: '#4f46e5',
      dark: '#818cf8',
    },
    background: {
      light: '#ffffff',
      dark: '#17191e',
    },
    radius: 'sm',
  },
  navigation: {
    repo: 'https://github.com/mtsgi/gradator2',
    actions: [
      {
        label: { ja: 'Playground', en: 'Playground' },
        href: '/playground',
      },
    ],
    cta: {
      label: { ja: 'エディタを開く', en: 'Open Editor' },
      href: 'https://mtsgi.github.io/gradator2/',
    },
    sidebar: {
      display: 'group',
    },
  },
  footer: {
    copyright: {
      ja: 'Gradator 2 — @gradator/core@0.1.0 & @gradator/css@0.1.0（開発版・npm 未公開）',
      en: 'Gradator 2 — @gradator/core@0.1.0 & @gradator/css@0.1.0 (Development preview, not published on npm)',
    },
    links: [
      {
        label: { ja: 'ビジュアルエディタ', en: 'Visual Editor' },
        href: 'https://mtsgi.github.io/gradator2/',
      },
      {
        label: { ja: 'Playground', en: 'Playground' },
        href: '/playground',
      },
      {
        label: { ja: 'API Reference', en: 'API Reference' },
        href: '/api-reference',
      },
      {
        label: { ja: '対応範囲・制約', en: 'Compatibility' },
        href: '/compatibility',
      },
    ],
  },
  agents: {
    llmsTxt: {
      enabled: true,
      details:
        'Gradator 2 is a framework-agnostic TypeScript CSS gradient toolkit (`@gradator/core@0.1.0` and `@gradator/css@0.1.0`, currently unreleased on npm — consume via repository workspace) paired with a Vue 3 visual editor. Supported CSS gradient kinds: `linear-gradient`, `radial-gradient`, `conic-gradient`, and their `repeating-*` variants, with `srgb` and `hsl` color spaces. Unsupported CSS features (`oklch()`, `calc()`, `var()`, color interpolation spaces, multi-layer backgrounds) are explicitly rejected with `UNSUPPORTED_SYNTAX`. This static documentation site publishes `llms.txt`, `llms-full.txt`, per-page `.md`, static JSON API (`/api/docs/pages.json`), OpenAPI 3.1 (`/openapi.json`), and `agent-readability.json`. Server-only features (MCP server, Ask AI, live search endpoint) are not hosted.',
    },
    api: true,
    skillMd: true,
  },
  feedback: false,
});
