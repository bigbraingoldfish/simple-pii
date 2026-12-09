import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  workers: 1,
  timeout: 120000,
  use: {
    baseURL: 'http://localhost:4111',
    viewport: { width: 1280, height: 800 },
    acceptDownloads: true,
  },
  webServer: {
    command: 'npm start',
    url: 'http://localhost:4111/',
    reuseExistingServer: true,
    timeout: 120000,
  },
});
