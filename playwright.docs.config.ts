import { defineConfig, devices } from '@playwright/test';

const rawBase = process.env.GRADATOR_DOCS_BASE ?? '/gradator2/docs';
const normalizedBase =
  rawBase === '/' || rawBase === ''
    ? '/'
    : `${rawBase.startsWith('/') ? rawBase : `/${rawBase}`}${rawBase.endsWith('/') ? '' : '/'}`;

const port = 4175;
const serverOrigin = `http://127.0.0.1:${String(port)}`;

export default defineConfig({
  testDir: './apps/docs/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'list',
  use: {
    baseURL: serverOrigin,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: `node apps/docs/scripts/serve-docs.ts --host 127.0.0.1 --port ${String(port)} --base ${normalizedBase}`,
    url: `${serverOrigin}${normalizedBase}`,
    reuseExistingServer: false,
    env: {
      ...process.env,
      GRADATOR_DOCS_BASE: normalizedBase,
    },
  },
});
