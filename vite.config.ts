import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  defaultPackage: {
    dev: './apps/web',
    build: './apps/web',
    preview: './apps/web',
  },
  resolve: {
    alias: {
      '@gradator/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
      '@gradator/css': fileURLToPath(new URL('./packages/css/src/index.ts', import.meta.url)),
    },
  },
  run: {
    cache: true,
  },
  lint: {
    plugins: ['typescript', 'unicorn', 'oxc'],
    ignorePatterns: [
      'dist/**',
      '**/dist/**',
      '**/.blume/**',
      'dist-pages/**',
      '.dist-pages-staging/**',
      'playwright-report/**',
      'test-results/**',
      'apps/docs/content/_generated/**',
      'apps/docs/src/generated/**',
    ],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    overrides: [
      {
        files: ['apps/web/**', 'apps/docs/islands/**'],
        plugins: ['vue'],
      },
      {
        files: ['**/*.test.ts', '**/*.spec.ts'],
        plugins: ['vitest'],
      },
    ],
  },
  fmt: {
    singleQuote: true,
    semi: true,
    ignorePatterns: [
      '**/dist/**',
      '**/.blume/**',
      'dist-pages/**',
      '.dist-pages-staging/**',
      'apps/docs/content/_generated/**',
      'apps/docs/src/generated/**',
    ],
  },
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
});
