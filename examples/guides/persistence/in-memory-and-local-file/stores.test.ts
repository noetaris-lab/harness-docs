import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalFileSessionStore } from '@noetaris/harness-store';
import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { createCounter, inMemory, localFiles } from './stores.ts';

test('the in-memory store keeps sessions for the life of the object', async () => {
  const output = await captureOutput(inMemory);
  expect(output).toBe('same store object:   count 5\na new store object:  count 1\n');
  saveOutput(import.meta.url, 'memory', output);
});

test('the local file store keeps sessions across store objects', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'sessions-')), 'data');
  const output = await captureOutput(() => localFiles(dir));
  expect(output).toBe('a new store object:  count 5\nfiles: counter/a.jsonl\nlines in a.jsonl: 2\n');
  saveOutput(import.meta.url, 'files', output);
});

test('the local file store creates its folder on the first save', async () => {
  const missing = join(mkdtempSync(join(tmpdir(), 'sessions-')), 'not', 'there');
  const errors: unknown[] = [];

  const outcome = await createCounter(new LocalFileSessionStore({ dir: missing })).run(
    { count: 1 },
    { sessionId: 'a', events: { onStoreError: (error: unknown) => errors.push(error) } },
  );

  expect(outcome.signal).toBe('done');
  expect(errors).toEqual([]);
  expect(existsSync(join(missing, 'counter', 'a.jsonl'))).toBe(true);
});
