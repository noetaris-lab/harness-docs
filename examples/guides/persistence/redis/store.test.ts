import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { demo } from './store.ts';

// Needs a Redis server: REDIS_URL=redis://host:port
const url = process.env.REDIS_URL;

test.skipIf(!url)('two workers on one session, with a real Redis server', async () => {
  const output = await captureOutput(() => demo(url!, `order-${randomUUID()}`));

  expect(output).toContain('worker-b while worker-a works: $error (SessionBusyError)');
  expect(output).toContain('worker-b afterwards: done, log ["worker-a worked","worker-b worked"]');
  expect(output).toContain('keys: myapp:{job:<session>}:runs');
  expect(output).toContain('history: not supported');
  saveOutput(import.meta.url, 'demo', output);
});
