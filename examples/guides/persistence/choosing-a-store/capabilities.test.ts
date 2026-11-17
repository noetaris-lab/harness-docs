import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { main } from './capabilities.ts';

test('the store classes have the features the page lists', async () => {
  const output = await captureOutput(main);

  expect(output).toMatch(/InMemorySessionStore +yes +yes +yes +no/);
  expect(output).toMatch(/LocalFileSessionStore +yes +yes +yes +no/);
  expect(output).toMatch(/PostgresSessionStore +yes +yes +yes +yes/);
  expect(output).toMatch(/RedisSessionStore +no +no +no +yes/);
  saveOutput(import.meta.url, 'capabilities', output);
});
