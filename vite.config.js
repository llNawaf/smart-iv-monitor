import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The dashboard talks to the local Python backend through /api.
// Vite forwards those requests to 127.0.0.1 (override with IVMON_API).
const api = process.env.IVMON_API ?? 'http://127.0.0.1:8000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { host: '127.0.0.1', port: 5173, proxy: { '/api': api } },
  preview: { host: '127.0.0.1', port: 4173, proxy: { '/api': api } },
  test: { environment: 'jsdom', include: ['src/**/*.test.{js,jsx}'] },
});
