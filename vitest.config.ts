import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    // Neon HTTP latency on a low-end connection varies a lot; these tests are
    // sequential and each request crosses the network.
    testTimeout: 90_000,
    hookTimeout: 60_000,
    reporters: ['default'],
  },
});
