// #region imports
import { createAgent, createHarness, field, type SessionStore } from '@noetaris/harness';
import { PostgresSessionStore } from '@noetaris/harness-store-postgres';
import pg from 'pg';
// #endregion imports

// #region open
/** Opens the store on a PostgreSQL database. Call `close` when the program ends. */
export function openStore(connectionString: string) {
  // The store uses a pool that you create, and that you close. It sets no timeout of its own.
  const pool = new pg.Pool({
    connectionString,
    query_timeout: 15_000, // pg gives up on a call whose answer does not come in time
    statement_timeout: 10_000, // the server ends a statement that runs or waits on a lock too long
    idle_in_transaction_session_timeout: 30_000, // the server ends a session left idle inside a transaction
  });
  // An idle connection that drops is reported here. Without a listener, it would end the process.
  pool.on('error', (error) => console.error('postgres pool:', error.message));
  const store = new PostgresSessionStore({ pool });
  return { store, pool, close: () => pool.end() };
}
// #endregion open

// #region migrate
/** Creates the store's tables when they are missing. Safe to call at every start, from every worker. */
export async function migrate(connectionString: string): Promise<void> {
  const { store, close } = openStore(connectionString);
  try {
    await store.migrate();
  } finally {
    await close();
  }
}
// #endregion migrate

// #region agent
/** A job that takes a moment, so that two workers can meet on the same session. */
export function createWorker(store: SessionStore, instanceId: string) {
  const harness = createHarness()({
    log: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
  })
    .store({ session: store })
    .loop((l) =>
      l
        .start()
        .step('work', {
          run: async () => {
            await new Promise((done) => setTimeout(done, 100));
            return { log: [`${instanceId} worked`] };
          },
          route: () => 'done',
        })
        .on('done')
        .end(),
    );
  // The fourth argument holds the agent options. `instanceId` names this process.
  return createAgent('job', harness, {}, { instanceId });
}
// #endregion agent

// #region demo
export async function demo(connectionString: string, sessionId: string): Promise<void> {
  const a = openStore(connectionString);
  const b = openStore(connectionString);
  try {
    // Two workers, each with its own pool, as two processes would have.
    const first = createWorker(a.store, 'worker-a').run({}, { sessionId });
    await new Promise((done) => setTimeout(done, 30));
    const busy = await createWorker(b.store, 'worker-b').run({}, { sessionId });
    console.log(`worker-b while worker-a works: ${busy.signal} (${busy.state.$error?.name})`);

    console.log(`worker-a: ${(await first).signal}`);
    const second = await createWorker(b.store, 'worker-b').run({}, { sessionId });
    console.log(`worker-b afterwards: ${second.signal}, log ${JSON.stringify(second.state.log)}`);

    // Every run is a row. The history is the rows of one session, oldest first.
    const history = await b.store.loadHistory('job', sessionId);
    console.log(`history: ${history.map((run) => `v${run.version} ${run.phase} by ${run.metadata?.instanceId}`).join(', ')}`);

    const rows = await b.pool.query(
      'select version, request_id from session_runs where agent_id = $1 and session_id = $2 order by version',
      ['job', sessionId],
    );
    console.log(`rows in session_runs: ${rows.rowCount}`);
    const claims = await b.pool.query('select count(*)::int as open from session_claims where session_id = $1', [sessionId]);
    console.log(`open claims after the runs: ${claims.rows[0].open}`);
  } finally {
    await a.close();
    await b.close();
  }
}
// #endregion demo
