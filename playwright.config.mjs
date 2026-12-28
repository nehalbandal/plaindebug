import { defineConfig } from '@playwright/test';

// Set SMOKE_URL to check a deployed site instead of the local build.
const liveUrl = process.env.SMOKE_URL;
const localUrl = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: { baseURL: liveUrl ?? localUrl },
  webServer: liveUrl ? undefined : {
    command: 'node scripts/serve-dist.mjs',
    url: localUrl,
    reuseExistingServer: false,
  },
});
