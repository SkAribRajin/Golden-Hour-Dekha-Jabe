import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The host stays the same, because the backend only accepts changes that come from its own site.
  server: { port: 5180, strictPort: true, proxy: { '/api': { target: 'http://localhost:9000', changeOrigin: false } } },
});
