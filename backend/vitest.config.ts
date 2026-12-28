import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: './test/services.ts',
    // The first run downloads the Docker images.
    hookTimeout: 120_000,
    // The test files share one database, so they take turns.
    fileParallelism: false,
  },
});
