import { InMemorySessionStore } from '@noetaris/harness-store';
import { expect, test } from 'vitest';
import { createWorker } from './worker.ts';

test('a worker adds its line to the log of the session and signs the stored run', async () => {
  const store = new InMemorySessionStore();

  await createWorker(store, 'worker-a').run({}, { sessionId: 'order-1' });
  const second = await createWorker(store, 'worker-b').run({}, { sessionId: 'order-1' });

  expect(second.signal).toBe('done');
  expect(second.state.log).toEqual(['worker-a worked', 'worker-b worked']);
  const history = await store.loadHistory('job', 'order-1');
  expect(history.map((run) => run.metadata?.instanceId)).toEqual(['worker-a', 'worker-b']);
});
