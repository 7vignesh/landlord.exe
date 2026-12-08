import { defineConfig } from '@playwright/test'

/**
 * Full-stack E2E: the real app (Vite + /api server), the local Amplify backend (Postgres + auth) and
 * local S3 (MinIO). Runs in the installed Microsoft Edge (Chromium) on desktop and phone viewports.
 *
 *   npm run test:e2e
 *
 * If nothing is listening on :5173, Playwright starts `aws amplifygen3 local run` itself.
 */
const aws = process.platform === 'win32' ? '"C:\\Program Files\\Amazon\\AWSCLIV2\\aws.exe"' : 'aws'

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 2,
  retries: 0,
  forbidOnly: true,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  globalSetup: './tests/e2e/global-setup.ts',
  globalTeardown: './tests/e2e/global-teardown.ts',
  use: {
    baseURL: 'http://localhost:5173',
    channel: 'msedge',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    permissions: ['clipboard-read', 'clipboard-write'],
    colorScheme: 'light',
  },
  projects: [
    { name: 'desktop-1280x800', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'mobile-390x844', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
  ],
  webServer: {
    command: `${aws} amplifygen3 local run`,
    url: 'http://localhost:5173/api/health',
    reuseExistingServer: true,
    timeout: 240_000,
    env: { AWS_AMPLIFY_TELEMETRY: '0' },
  },
})
