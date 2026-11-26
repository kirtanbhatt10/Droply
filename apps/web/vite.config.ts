import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const SIGNALING_TARGET = process.env.DROPLY_SIGNALING_TARGET ?? 'http://localhost:3001';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    // In development the web app and the signaling server share an origin
    // through this proxy, exactly like the Nginx setup in production.
    proxy: {
      '/socket.io': { target: SIGNALING_TARGET, ws: true, changeOrigin: false },
      '/healthz': { target: SIGNALING_TARGET },
    },
  },
  preview: {
    port: 4173,
    strictPort: true,
    proxy: {
      '/socket.io': { target: SIGNALING_TARGET, ws: true, changeOrigin: false },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 700,
  },
  test: {
    name: 'web',
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
  },
});
