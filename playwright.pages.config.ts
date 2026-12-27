import { defineConfig, devices } from '@playwright/test';
import { resolveSiteConfig } from './scripts/lib/site-config.ts';

const site = resolveSiteConfig({ mode: 'pages', env: process.env });
const port = 4174;
const serverOrigin = `http://127.0.0.1:${String(port)}`;

export default defineConfig({
  testDir: './apps/web/e2e-pages',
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
    command: `node scripts/serve-pages.ts --host 127.0.0.1 --port ${String(port)}`,
    url: `${serverOrigin}${site.basePath}`,
    reuseExistingServer: false,
    env: {
      ...process.env,
      GRADATOR_SITE_ORIGIN: site.siteOrigin,
      GRADATOR_BASE_PATH: site.basePath,
    },
  },
});
