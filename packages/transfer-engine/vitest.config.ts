import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'transfer-engine',
    // Node provides Blob, File, crypto.getRandomValues and TextEncoder; the
    // DataChannel is replaced by an in-memory pair (see test/memory-channel.ts).
    environment: 'node',
    include: ['src/**/*.test.ts'],
    testTimeout: 20_000,
  },
});
