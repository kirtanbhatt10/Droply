import { defineConfig, devices } from '@playwright/test';

/**
 * Real-browser integration tests: two independent browser contexts connect
 * through the real signaling server and transfer files over real WebRTC
 * DataChannels. Nothing in these tests is mocked.
 *
 * Set PLAYWRIGHT_CHROME_PATH to use an installed Chrome instead of the
 * Playwright-managed Chromium (e.g. in sandboxes without browser downloads).
 */
const chromePath = process.env.PLAYWRIGHT_CHROME_PATH;
/** Point the suite at an already-running deployment (e.g. the production build). */
const externalUrl = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: externalUrl ?? 'http://localhost:5173',
    trace: 'retain-on-failure',
    acceptDownloads: true,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          ...(chromePath ? { executablePath: chromePath } : {}),
          // Expose raw host candidates so two contexts on one machine can
          // connect without mDNS resolution (unavailable in CI containers).
          args: ['--disable-features=WebRtcHideLocalIpsWithMdns', '--no-sandbox'],
        },
      },
    },
  ],
  webServer: externalUrl
    ? undefined
    : [
        {
          command: 'npm run dev -w @droply/signaling-server',
          url: 'http://localhost:3001/healthz',
          reuseExistingServer: !process.env.CI,
          env: { NODE_ENV: 'development', LOG_LEVEL: 'warn', STUN_URLS: '' },
          timeout: 60_000,
        },
        {
          command: 'npm run dev -w @droply/web',
          url: 'http://localhost:5173',
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
        },
      ],
});
