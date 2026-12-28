import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    // The API runs on its own port in development. The proxy keeps everything on one origin.
    proxy: {
      '/api': 'http://localhost:8080',
      // Uploaded files come from the local storage. Placeholder clips are plain files in public/.
      '/media/clips': 'http://localhost:8333',
      '/media/images': 'http://localhost:8333',
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
  },
});
