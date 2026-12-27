import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const apiBuilt = existsSync(resolve(__dirname, 'apps/api/dist/main.js'));
const E2E_API_PORT = process.env.E2E_API_PORT || '4100';
const E2E_WEB_PORT = process.env.E2E_WEB_PORT || '3100';
const E2E_APP_URL = `http://localhost:${E2E_WEB_PORT}`;
const E2E_API_URL = `http://localhost:${E2E_API_PORT}/api/v1`;

process.env.E2E_API_URL = E2E_API_URL;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 120_000,
  expect: {
    timeout: 20_000,
  },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: E2E_APP_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: apiBuilt ? 'pnpm --filter @workspace/api start' : 'pnpm --filter @workspace/api dev',
      url: `${E2E_API_URL}/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        PORT: E2E_API_PORT,
        APP_URL: E2E_APP_URL,
        API_URL: `http://localhost:${E2E_API_PORT}`,
        CORS_ORIGIN: E2E_APP_URL,
      },
    },
    {
      command: `pnpm --filter @workspace/web exec next build && pnpm --filter @workspace/web exec next start --port ${E2E_WEB_PORT}`,
      url: `${E2E_APP_URL}/login`,
      reuseExistingServer: false,
      timeout: 240_000,
      env: {
        NEXT_DIST_DIR: '.next-e2e',
        NEXT_PUBLIC_API_URL: E2E_API_URL,
      },
    },
  ],
});
