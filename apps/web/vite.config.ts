import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite-plus';
import { resolveBuildInfo } from '../../scripts/lib/build-info.ts';
import { resolveSiteConfig } from '../../scripts/lib/site-config.ts';

const siteConfig = resolveSiteConfig({ mode: 'web', env: process.env });
const buildInfo = resolveBuildInfo({ site: siteConfig, env: process.env });

export default defineConfig({
  base: siteConfig.basePath,
  define: {
    __GRADATOR_BUILD_INFO__: JSON.stringify(buildInfo),
    __GRADATOR_SITE_CONFIG__: JSON.stringify(siteConfig),
  },
  plugins: [vue()],
  resolve: {
    alias: {
      '@gradator/core': fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url)),
      '@gradator/css': fileURLToPath(new URL('../../packages/css/src/index.ts', import.meta.url)),
    },
  },
});
