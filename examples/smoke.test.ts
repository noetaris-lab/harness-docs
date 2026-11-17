import { expect, test } from 'vitest';
import { createHarness } from '@noetaris/harness';

test('the published packages resolve inside the workspace', () => {
  expect(typeof createHarness).toBe('function');
});
