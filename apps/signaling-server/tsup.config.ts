import { defineConfig } from 'tsup';

// Bundles the server and the workspace-only @droply/shared package into a single
// ESM file. Runtime dependencies from npm stay external and are installed in the
// production image.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
  noExternal: ['@droply/shared'],
});
