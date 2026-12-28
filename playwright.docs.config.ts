import { defineConfig, devices } from '@playwright/test';
import { resolveSiteConfig } from './scripts/lib/site-config.ts';

const site = resolveSiteConfig({ mode: 'docs', env: process.env });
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
    command: `node apps/docs/scripts/serve-docs.ts --host 127.0.0.1 --port ${String(port)} --base ${site.docsBasePath}`,
    url: `${serverOrigin}${site.docsBasePath}`,
    reuseExistingServer: false,
    env: {
      ...process.env,
      GRADATOR_DOCS_SITE: site.siteOrigin,
      GRADATOR_DOCS_BASE: site.docsBasePath,
    },
  },
});
