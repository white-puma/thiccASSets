import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
    // Hashing passwords is slow on purpose, and small home servers run these tests too.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
