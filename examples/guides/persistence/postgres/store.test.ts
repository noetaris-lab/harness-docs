import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { demo, migrate, openStore } from './store.ts';

// Needs a PostgreSQL database: PG_URL=postgres://user:password@host:port/database
const url = process.env.PG_URL;

test('the store object is created without a connection', async () => {
  const { store, close } = openStore('postgres://agent:agent@127.0.0.1:1/agent');
  expect(typeof store.claim).toBe('function');
  await close();
});

test('the pool has timeouts, so a half-dead connection does not hang a save', async () => {
  const { pool, close } = openStore('postgres://agent:agent@127.0.0.1:1/agent');
  expect(pool.options).toMatchObject({
    query_timeout: 15_000,
    statement_timeout: 10_000,
    idle_in_transaction_session_timeout: 30_000,
  });
  await close();
});

test.skipIf(!url)('two workers on one session, with a real database', async () => {
  await migrate(url!);
  // Running it again changes nothing.
  await migrate(url!);

  const output = await captureOutput(() => demo(url!, `order-${randomUUID()}`));

  expect(output).toContain('worker-b while worker-a works: $error (SessionBusyError)');
  expect(output).toContain('worker-b afterwards: done, log ["worker-a worked","worker-b worked"]');
  expect(output).toContain('history: v0 completed by worker-a, v1 completed by worker-b');
  expect(output).toContain('rows in session_runs: 2');
  expect(output).toContain('open claims after the runs: 0');
  saveOutput(import.meta.url, 'demo', output);
});
