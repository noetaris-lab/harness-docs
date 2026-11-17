import { defineConfig } from 'vitest/config';

// One test run for the whole workspace. Tests use mock providers only: no API keys,
// and no network beyond servers that a test starts itself on localhost.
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
