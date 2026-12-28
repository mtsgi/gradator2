import { defineConfig } from 'blume';
import {
  formatPublishModeLabel,
  formatShortCommitTag,
} from '../../scripts/lib/build-info-types.ts';
import { resolveBuildInfo } from '../../scripts/lib/build-info.ts';
import { resolveSiteConfig } from '../../scripts/lib/site-config.ts';

const siteConfig = resolveSiteConfig({ mode: 'docs', env: process.env });
const buildInfo = resolveBuildInfo({ site: siteConfig, env: process.env });
const shortTag = formatShortCommitTag(buildInfo);
const jaModeLabel = formatPublishModeLabel(buildInfo.publishMode, 'ja');
const enModeLabel = formatPublishModeLabel(buildInfo.publishMode, 'en');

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
    site: siteConfig.siteOrigin,
    base: siteConfig.docsBaseNoTrailing === '' ? '/' : siteConfig.docsBaseNoTrailing,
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
    id: `gradator2-dev-${buildInfo.packages.core.replaceAll('.', '-')}`,
    dismissible: false,
    content: {
      ja: `開発版ドキュメント（@gradator/core@${buildInfo.packages.core} / @gradator/css@${buildInfo.packages.css} · commit ${shortTag}）— npm 未公開のため現在はリポジトリのワークスペースから利用できます。`,
      en: `Development docs (@gradator/core@${buildInfo.packages.core} / @gradator/css@${buildInfo.packages.css} · commit ${shortTag}) — packages are not yet published to npm; use them from the repository workspace.`,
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
    repo: siteConfig.githubRepoUrl,
    actions: [
      {
        label: { ja: 'Playground', en: 'Playground' },
        href: '/playground',
      },
    ],
    cta: {
      label: { ja: 'エディタを開く', en: 'Open Editor' },
      href: siteConfig.editorUrl,
    },
    sidebar: {
      display: 'group',
    },
  },
  footer: {
    copyright: {
      ja: `Gradator 2 — @gradator/core@${buildInfo.packages.core} & @gradator/css@${buildInfo.packages.css}（開発版・npm 未公開 · ${shortTag} · ${jaModeLabel}）`,
      en: `Gradator 2 — @gradator/core@${buildInfo.packages.core} & @gradator/css@${buildInfo.packages.css} (Development preview, not published on npm · ${shortTag} · ${enModeLabel})`,
    },
    links: [
      {
        label: { ja: 'ビジュアルエディタ', en: 'Visual Editor' },
        href: siteConfig.editorUrl,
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
      {
        label: { ja: `ビルド: ${shortTag}`, en: `Build: ${shortTag}` },
        href: buildInfo.commitUrl,
      },
    ],
  },
  agents: {
    llmsTxt: {
      enabled: true,
      details: `Gradator 2 is a framework-agnostic TypeScript CSS gradient toolkit (\`@gradator/core@${buildInfo.packages.core}\` and \`@gradator/css@${buildInfo.packages.css}\`, currently unreleased on npm — consume via repository workspace; build \`${shortTag}\` ${buildInfo.commitUrl}) paired with a Vue 3 visual editor (${siteConfig.editorUrl}). Supported CSS gradient kinds: \`linear-gradient\`, \`radial-gradient\`, \`conic-gradient\`, and their \`repeating-*\` variants, with \`srgb\` and \`hsl\` color spaces. Unsupported CSS features (\`oklch()\`, \`calc()\`, \`var()\`, color interpolation spaces, multi-layer backgrounds) are explicitly rejected with \`UNSUPPORTED_SYNTAX\`. This static documentation site (${siteConfig.docsUrl}) publishes \`llms.txt\`, \`llms-full.txt\`, per-page \`.md\`, static JSON API (\`/api/docs/pages.json\`), OpenAPI 3.1 (\`/openapi.json\`), and \`agent-readability.json\`. Server-only features (MCP server, Ask AI, live search endpoint) are not hosted.`,
    },
    api: true,
    skillMd: true,
    markdownComponents: {
      EditorLink: ({ props, children }) => {
        const label =
          (typeof props.label === 'string' && props.label.trim().length > 0
            ? props.label.trim()
            : children.trim()) || 'Gradator 2 Visual Editor';
        const description =
          typeof props.description === 'string' && props.description.trim().length > 0
            ? ` — ${props.description.trim()}`
            : '';
        return `[${label}](${siteConfig.editorUrl})${description}`;
      },
      BuildInfoPills: ({ props }) => {
        const locale = props.locale === 'en' ? 'en' : 'ja';
        const status =
          locale === 'en' ? 'Development preview (not published on npm)' : '開発版・npm 未公開';
        return `- \`@gradator/core@${buildInfo.packages.core}\` / \`@gradator/css@${buildInfo.packages.css}\` · [commit \`${shortTag}\`](${buildInfo.commitUrl}) · ${status}`;
      },
      DocsAiPaths: ({ props }) => {
        const locale = props.locale === 'en' ? 'en' : 'ja';
        if (locale === 'en') {
          return [
            `- Project root guide: \`${siteConfig.basePath}llms.txt\` (overview and links to authoritative files under \`${siteConfig.docsBasePath}\`)`,
            `- Authoritative Docs corpus: \`${siteConfig.docsBasePath}llms.txt\`, \`${siteConfig.docsBasePath}llms-full.txt\``,
            `- Per-page Markdown mirrors: \`${siteConfig.docsBasePath}<route>.md\`, \`${siteConfig.docsBasePath}<route>.mdx\``,
            `- Static JSON API & OpenAPI: \`${siteConfig.docsBasePath}api/docs/pages.json\`, \`${siteConfig.docsBasePath}api/docs/navigation.json\`, \`${siteConfig.docsBasePath}openapi.json\``,
            `- Discovery manifests: \`${siteConfig.docsBasePath}agent-readability.json\`, \`${siteConfig.docsBasePath}skill.md\`, \`${siteConfig.docsBasePath}.well-known/agent-skills/index.json\`, \`${siteConfig.docsBasePath}.well-known/api-catalog\`, \`${siteConfig.docsBasePath}.well-known/ai-catalog.json\`, \`${siteConfig.docsBasePath}.well-known/ard.json\``,
          ].join('\n');
        }
        return [
          `- プロジェクトルート案内用: \`${siteConfig.basePath}llms.txt\`（概要と \`${siteConfig.docsBasePath}\` 配下の正本成果物へのリンク）`,
          `- Docs 配下正本: \`${siteConfig.docsBasePath}llms.txt\` / \`${siteConfig.docsBasePath}llms-full.txt\``,
          `- 各ページの生 Markdown ミラー: \`${siteConfig.docsBasePath}<route>.md\`・\`${siteConfig.docsBasePath}<route>.mdx\``,
          `- 静的 JSON API & OpenAPI: \`${siteConfig.docsBasePath}api/docs/pages.json\`, \`${siteConfig.docsBasePath}api/docs/navigation.json\`, \`${siteConfig.docsBasePath}openapi.json\``,
          `- 発見用メタデータ: \`${siteConfig.docsBasePath}agent-readability.json\`, \`${siteConfig.docsBasePath}skill.md\`, \`${siteConfig.docsBasePath}.well-known/agent-skills/index.json\`, \`${siteConfig.docsBasePath}.well-known/api-catalog\`, \`${siteConfig.docsBasePath}.well-known/ai-catalog.json\`, \`${siteConfig.docsBasePath}.well-known/ard.json\``,
        ].join('\n');
      },
    },
  },
  feedback: false,
});
