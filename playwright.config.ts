import { defineConfig, devices } from '@playwright/test';

// End-to-end browser tests. Playwright starts the API (port 4199) and the web
// app (port 3100) itself, against DATABASE_URL (Postgres must be running).
//   npm run test:e2e
// Emails are printed to e2e-results/api.log, where the tests read login codes.

const API_PORT = 4199;
const WEB_PORT = 3100;

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e-results/artifacts',
  timeout: 180_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'e2e-results/report' }]] : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
    viewport: { width: 1360, height: 900 },
    launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
  },
  webServer: [
    {
      command:
        `mkdir -p e2e-results && cd apps/api && ` +
        `PORT=${API_PORT} APP_URL=http://localhost:${WEB_PORT} RATE_LIMIT_SCALE=100 STORAGE_DRIVER=memory ` +
        `DESIGNER_SUBSCRIPTION_REQUIRED=false npx tsx src/server.ts > ../../e2e-results/api.log 2>&1`,
      url: `http://localhost:${API_PORT}/api/health`,
      timeout: 90_000,
      reuseExistingServer: false,
    },
    {
      command: `cd apps/web && API_URL=http://localhost:${API_PORT} npx vite --port=${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      timeout: 90_000,
      reuseExistingServer: false,
    },
  ],
});
