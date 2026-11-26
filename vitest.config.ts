import { defineConfig } from 'vitest/config';

// Each workspace owns its own Vitest config; this file only aggregates them so
// `npm test` at the repository root runs every unit and mocked-integration suite.
// Real-browser WebRTC tests live in tests/e2e and run through Playwright instead.
export default defineConfig({
  test: {
    projects: [
      'packages/shared',
      'packages/transfer-engine',
      'apps/signaling-server',
      'apps/web',
      'tests/integration',
    ],
  },
});
