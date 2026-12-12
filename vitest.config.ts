import { defineConfig } from 'vitest/config';

// Keep unit tests independent of the Cloudflare Worker environment plugin.
export default defineConfig({
  test: {
    include: ['worker/tests/**/*.test.ts'],
    environment: 'node',
  },
});
