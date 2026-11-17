import { createAgent, createHarness, field, type SessionStore } from '@noetaris/harness';
import { PostgresSessionStore } from '@noetaris/harness-store-postgres';
import pg from 'pg';
import { expect, test } from 'vitest';
import { saveOutput } from '../../../_shared/capture.ts';
import { ClaimingMemoryStore } from '../../persistence/custom-store/claiming-store.ts';
import { findUnfinishedSessions, recoverSession } from './recover.ts';

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** A three-step job. With `dies`, the second step never returns: the process "died" there. */
function jobOn(store: SessionStore, instanceId: string, options: { dies?: boolean; fails?: { left: number } } = {}) {
  const harness = createHarness()({ done: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }) })
    .store({ session: store })
    .loop((l) =>
      l
        .start()
        .step('fetch', { run: () => ({ done: [`fetch by ${instanceId}`] }) })
        .step('process', {
          run: () => {
            if (options.dies) return new Promise<never>(() => {});
            if (options.fails && options.fails.left-- > 0) throw new Error('disk full');
            return { done: [`process by ${instanceId}`] };
          },
        })
        .step('store', { run: () => ({ done: [`store by ${instanceId}`] }), route: () => 'done' })
        .on('done')
        .end(),
    );
  return createAgent('job', harness, {}, { instanceId, checkpoint: 'step', claimOptions: { ttlMs: 60 } });
}

test('a session whose process died is continued once its claim has run out', async () => {
  const store = new ClaimingMemoryStore();
  const lines: string[] = [];

  // Process 1 starts the job and dies in the second step.
  void jobOn(store, 'process-1', { dies: true }).run({}, { sessionId: 'job-1' });
  await wait(20);

  const sweeper = jobOn(store, 'process-2');
  lines.push(`at once:         ${await recoverSession(sweeper, 'job-1')}`);
  await wait(80); // longer than the claim lives
  lines.push(`after the claim: ${await recoverSession(sweeper, 'job-1')}`);
  lines.push(`again:           ${await recoverSession(sweeper, 'job-1')}`);
  lines.push(`steps: ${JSON.stringify((await store.load('job', 'job-1'))?.finalState.done)}`);

  expect(lines).toEqual([
    'at once:         still owned by a live process',
    'after the claim: continued, ended with done',
    'again:           nothing to do (completed)',
    'steps: ["fetch by process-1","process by process-2","store by process-2"]',
  ]);
  saveOutput(import.meta.url, 'recover', lines.join('\n'));
});

test('a session that ended on an error is tried again, and one that waits for a person is left alone', async () => {
  const store = new ClaimingMemoryStore();
  const failing = jobOn(store, 'process-1', { fails: { left: 2 } });
  await failing.run({}, { sessionId: 'job-2' });

  expect(await recoverSession(failing, 'job-2')).toBe('failed again: disk full');
  expect(await recoverSession(failing, 'job-2')).toBe('continued, ended with done');
  expect(await recoverSession(failing, 'never-started')).toBe('nothing to do (fresh)');
});

// Needs a PostgreSQL database: PG_URL=postgres://user:password@host:port/database
test.skipIf(!process.env.PG_URL)('the query finds sessions whose newest run is an old checkpoint', async () => {
  const pool = new pg.Pool({ connectionString: process.env.PG_URL });
  const store = new PostgresSessionStore({ pool });
  try {
    await store.migrate();
    await pool.query("delete from session_runs where agent_id = 'job'");
    await pool.query("delete from session_claims where agent_id = 'job'");

    void jobOn(store, 'process-1', { dies: true }).run({}, { sessionId: 'stuck' });
    await jobOn(store, 'process-1').run({}, { sessionId: 'finished' });
    await wait(150);

    expect(await findUnfinishedSessions(pool, 'job', 100)).toEqual(['stuck']);
    // A checkpoint that is still young is not reported.
    expect(await findUnfinishedSessions(pool, 'job', 60_000)).toEqual([]);
    expect(await recoverSession(jobOn(store, 'process-2'), 'stuck')).toBe('continued, ended with done');
    expect(await findUnfinishedSessions(pool, 'job', 0)).toEqual([]);
  } finally {
    await pool.end();
  }
});
