/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig(({ mode, command }) => {
  const live = loadEnv(mode, __dirname, 'VITE_').VITE_API_MODE === 'live';
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: [
        // Live builds leave the demo (in-memory sample data) out entirely: nothing of it is downloaded or visible
        // with "Inspect". The demo build, the dev server and the tests keep it.
        ...(live && command === 'build' ? [{ find: /^@\/services\/adapters\/mock$/, replacement: path.resolve(__dirname, 'src/services/adapters/mock-disabled.ts') }] : []),
        { find: '@', replacement: path.resolve(__dirname, 'src') },
      ],
    },
    // Dev only: forward API calls to the Laravel backend (php artisan serve → 127.0.0.1:8000) so the browser sees
    // one origin and Sanctum's session cookie + CSRF work. Has no effect while VITE_API_MODE=mock.
    server: {
      proxy: {
        '/api': { target: 'http://127.0.0.1:8000', changeOrigin: false },
        '/sanctum': { target: 'http://127.0.0.1:8000', changeOrigin: false },
      },
    },
    test: {
      environment: 'jsdom',
      globals: false,
      setupFiles: ['./src/tests/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
      css: false,
      // jsdom + userEvent typing is slow; the longest form tests take ~4s alone and more under parallel load.
      testTimeout: 20000,
    },
  };
});
