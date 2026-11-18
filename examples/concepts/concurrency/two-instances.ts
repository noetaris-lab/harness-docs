// #region agent
import { createAgent, createHarness, field, type ErrorInfo, type SessionStore } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';
import { ClaimingMemoryStore } from '../../guides/persistence/custom-store/claiming-store.ts';

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** One agent definition. Each call makes the agent object of one "process". */
function instance(name: string, store: SessionStore, options: { workMs: number; keepAlive?: boolean; claimTtlMs?: number }) {
  const harness = createHarness()({
    log: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
  })
    .store({ session: store })
    .loop((l) =>
      l
        .start()
        .step('work', {
          run: async (_state, ctx) => {
            // A long step tells the store that it is still alive.
            const stop = options.keepAlive ? ctx.keepAlive({ every: 20 }) : () => {};
            try {
              await wait(options.workMs);
            } finally {
              stop();
            }
            return { log: [`${name} worked`] };
          },
          route: () => 'done',
        })
        .on('done')
        .end(),
    );
  return createAgent('job', harness, {}, {
    instanceId: name,
    ...(options.claimTtlMs ? { claimOptions: { ttlMs: options.claimTtlMs } } : {}),
  });
}
// #endregion agent

// #region describe
type Outcome = { signal: string | null; state: Record<string, unknown> };
const describe = (who: string, outcome: Outcome) => {
  const error = outcome.state.$error as ErrorInfo | null;
  console.log(`  ${who}: signal ${outcome.signal}${error ? ` (${error.name})` : ''}, log ${JSON.stringify(outcome.state.log)}`);
};
// #endregion describe

// #region no-claims
/** Two instances run the same session at the same time on a store without claims. */
export async function withoutClaims(): Promise<void> {
  console.log('without claims:');
  const store = new InMemorySessionStore();
  const errors: string[] = [];
  const onStoreError = (who: string) => ({
    onStoreError: (error: unknown, phase: string) => void errors.push(`${who}: ${(error as Error).name} (${phase})`),
  });

  const [a, b] = await Promise.all([
    instance('A', store, { workMs: 30 }).run({}, { sessionId: 's', events: onStoreError('A') }),
    instance('B', store, { workMs: 60 }).run({}, { sessionId: 's', events: onStoreError('B') }),
  ]);
  describe('A', a);
  describe('B', b);
  console.log(`  store errors: ${errors.join('; ') || 'none'}`);
  console.log(`  saved: ${JSON.stringify((await store.load('job', 's'))?.finalState.log)}`);
}
// #endregion no-claims

// #region claims
/** The same, on a store with claims: the second instance is told that the session is busy. */
export async function withClaims(): Promise<void> {
  console.log('with claims:');
  const store = new ClaimingMemoryStore();
  const first = instance('A', store, { workMs: 60 }).run({}, { sessionId: 's' });
  await wait(10);
  describe('B, while A works', await instance('B', store, { workMs: 10 }).run({}, { sessionId: 's' }));
  describe('A', await first);
  describe('B, after A', await instance('B', store, { workMs: 10 }).run({}, { sessionId: 's' }));
}
// #endregion claims

// #region takeover
/** A's step takes longer than its claim lives. B takes the session over. */
export async function takeover(keepAlive: boolean): Promise<void> {
  console.log(keepAlive ? 'a long step with keepAlive:' : 'a long step without keepAlive:');
  const store = new ClaimingMemoryStore();
  const first = instance('A', store, { workMs: 150, claimTtlMs: 50, keepAlive }).run({}, { sessionId: 's' });
  await wait(90); // longer than A's claim lives
  describe('B, after A\'s claim time', await instance('B', store, { workMs: 10, claimTtlMs: 50 }).run({}, { sessionId: 's' }));
  describe('A', await first);
  console.log(`  saved: ${JSON.stringify((await store.load('job', 's'))?.finalState.log)}`);
}
// #endregion takeover

export async function main(): Promise<void> {
  await withoutClaims();
  await withClaims();
  await takeover(false);
  await takeover(true);
}
