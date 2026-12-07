import { defineConfig, devices } from '@playwright/test';
const port = process.env.DROPY_E2E_PORT ?? '8787';
const origin = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90000,
  expect: { timeout: 20000 },
  workers: 1,
  outputDir: 'test-results/web',
  use: {
    baseURL: origin,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run start',
    url: `${origin}/api/health`,
    env: { PORT: port, HOST: '127.0.0.1' },
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
  },
});
