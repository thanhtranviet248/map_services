import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:4000', '/sdk.js': 'http://localhost:4000', '/vendor': 'http://localhost:4000', '/examples': 'http://localhost:4000' } },
});
