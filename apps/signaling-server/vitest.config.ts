import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'signaling-server',
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
