/// <reference types="vite/client" />

declare const __GRADATOR_BUILD_INFO__: import('../../../scripts/lib/build-info-types.ts').GradatorBuildInfo;
declare const __GRADATOR_SITE_CONFIG__: import('../../../scripts/lib/site-config.ts').GradatorSiteConfig;

interface ImportMetaEnv {
  readonly VITE_GRADATOR_DOCS_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<Record<string, never>, Record<string, never>, unknown>;
  export default component;
}
