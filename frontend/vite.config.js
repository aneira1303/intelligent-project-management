import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const backend = 'http://localhost:5000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // In development the browser talks to Vite, which passes API calls on to the backend.
  server: { port: 5173, proxy: { '/api': backend, '/socket.io': { target: backend, ws: true } } },
  build: { chunkSizeWarningLimit: 700 },
  test: { environment: 'jsdom', globals: true, setupFiles: './src/utils/testSetup.js' },
});
