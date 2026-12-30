import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'test/e2e',
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: 'http://localhost:8123', ...devices['Pixel 7'], channel: 'chrome' },
  webServer: { command: 'node scripts/serve.js', env: { PORT: '8123' }, url: 'http://localhost:8123' },
});
