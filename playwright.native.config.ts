import { defineConfig, devices } from '@playwright/test';
const origin = `http://127.0.0.1:${process.env.DROPY_NATIVE_E2E_PORT ?? '5173'}`;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90000,
  expect: { timeout: 20000 },
  workers: 1,
  outputDir: 'test-results/native-core',
  use: {
    baseURL: origin,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
  },
  projects: [{ name: 'chromium-rust-coordinator', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node scripts/native-e2e.mjs',
    url: origin,
    reuseExistingServer: false,
    timeout: 120000,
  },
});
