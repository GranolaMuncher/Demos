import { defineConfig, devices } from '@playwright/test';

// e2e runs against `wrangler dev --env test` with a fresh local D1 each run, so rate limits
// (code requests per IP, submissions per IP) never carry over between runs.
const PORT = 8799;
const STATE = '.wrangler/e2e-state';

export default defineConfig({
  testDir: 'test/e2e',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    browserName: 'chromium',
  },
  projects: [
    {
      name: 'iphone-13',
      use: { ...devices['iPhone 13'], browserName: 'chromium' },
    },
  ],
  webServer: {
    command: `rm -rf ${STATE} && npx wrangler d1 migrations apply hire-test-local --local --env test --persist-to ${STATE} && npx wrangler dev --env test --port ${PORT} --persist-to ${STATE}`,
    url: `http://localhost:${PORT}/api/health`,
    timeout: 120_000,
    reuseExistingServer: false,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
