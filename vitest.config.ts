import { defineConfig } from 'vitest/config';

// One test run for the whole workspace. Tests use mock providers only:
// no network, no API keys.
export default defineConfig({
  test: {
    include: [
      'examples/**/*.test.ts',
      'tutorial/**/*.test.ts',
      'site/test/**/*.test.ts',
    ],
    exclude: ['**/node_modules/**', '**/dist/**'],
    passWithNoTests: true,
  },
});
