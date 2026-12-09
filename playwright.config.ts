import { defineConfig, devices } from '@playwright/test';

const syncPreview = process.env.PLAYWRIGHT_SYNC_PREVIEW === '1';

export default defineConfig({
  testDir: './tests',
  testMatch: '*.e2e.ts',
  fullyParallel: true,
  workers: 3,
  use: { baseURL: syncPreview ? 'http://127.0.0.1:4180' : 'http://localhost:4173', trace: 'retain-on-failure' },
  webServer: syncPreview ? undefined : { command: 'npm run preview', url: 'http://localhost:4173', reuseExistingServer: false },
  projects: [
    { name: 'Chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
    { name: 'WebKit', use: { ...devices['Desktop Safari'] } },
  ],
});
