import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite-plus';
import { DEFAULT_LOCAL_BASE_PATH, resolveBasePath } from './src/lib/base-path.ts';

export default defineConfig({
  base: resolveBasePath(process.env.GRADATOR_BASE_PATH, DEFAULT_LOCAL_BASE_PATH),
  plugins: [vue()],
  resolve: {
    alias: {
      '@gradator/core': fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url)),
      '@gradator/css': fileURLToPath(new URL('../../packages/css/src/index.ts', import.meta.url)),
    },
  },
});
