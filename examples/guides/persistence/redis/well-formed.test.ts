import { randomUUID } from 'node:crypto';
import { RedisSessionStore } from '@noetaris/harness-store-redis';
import { Redis } from 'ioredis';
import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { demo } from './well-formed.ts';

const cut = 'Hello 👋'.slice(0, -1);

test('toWellFormed replaces a lone surrogate and keeps a valid pair', () => {
  expect(cut.toWellFormed()).toBe('Hello �');
  expect('Hello 👋'.toWellFormed()).toBe('Hello 👋');
});

test('the store refuses a run with a lone surrogate before it sends anything', async () => {
  // The client never connects: the store checks the run first.
  const client = new Redis({ lazyConnect: true });
  const store = new RedisSessionStore({ client });
  const run = {
    version: 0,
    runId: 'run-1',
    phase: 'done',
    initialState: {},
    finalState: { notes: [cut] },
  } as unknown as Parameters<typeof store.save>[2];

  await expect(store.save('notes', 's', run)).rejects.toThrow(
    new TypeError('save: run.finalState.notes[0] must be a well-formed string — got a string with a lone surrogate'),
  );
  expect(client.status).toBe('wait');
  client.disconnect();
});

// Needs a Redis server: REDIS_URL=redis://host:port
const url = process.env.REDIS_URL;

test.skipIf(!url)('cut text is not saved, and cleaned text is, with a real Redis server', async () => {
  const output = await captureOutput(() => demo(url!, `notes-${randomUUID()}`));

  expect(output).toContain('onStoreError (persist): save: run.');
  expect(output).toContain('must be a well-formed string — got a string with a lone surrogate');
  expect(output).toContain('as it came: done, stored: nothing');
  expect(output).toContain('cleaned: done, stored: ["Hello �"]');
  saveOutput(import.meta.url, 'well-formed', output);
});
