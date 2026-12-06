import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

export default defineConfig({
  root: 'apps/web',
  plugins: [react(), tailwind()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/signal': { target: 'ws://127.0.0.1:8787', ws: true },
      '/api': { target: 'http://127.0.0.1:8787' },
    },
  },
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
    // Android 12 shipped with Chromium 95; do not emit newer JavaScript syntax.
    target: ['chrome95', 'safari15'],
  },
  clearScreen: false,
});
