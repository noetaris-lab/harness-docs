// #region helpers
import { createAgent, createHarness, field, type SessionStore, type StoredRun } from '@noetaris/harness';
import { expect, test } from 'vitest';
import { MapSessionStore } from './map-store.ts';

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** An agent that appends to a log, with an optional question, on the store under test. */
function agentOn(store: SessionStore, options: { instanceId?: string; workMs?: number; claimTtlMs?: number } = {}) {
  const harness = createHarness()({
    log: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
    ask: field<boolean>({ default: () => false }),
  })
    .store({ session: store })
    .loop((l) =>
      l
        .start()
        .step('work', {
          run: async (state, ctx) => {
            if (options.workMs) await wait(options.workMs);
            if (state.ask) await ctx.interrupt('ok?', 'q');
            return { log: [`${options.instanceId ?? 'agent'} worked`], ask: false };
          },
          route: () => 'done',
        })
        .on('done')
        .end(),
    );
  return createAgent('job', harness, {}, {
    ...(options.instanceId ? { instanceId: options.instanceId } : {}),
    ...(options.claimTtlMs ? { claimOptions: { ttlMs: options.claimTtlMs } } : {}),
  });
}

const run = (version: number, extra: Partial<StoredRun> = {}): StoredRun => ({
  agentId: 'job', sessionId: 's', runId: `run-${version}`, version, phase: 'completed',
  startedAt: '2026-01-01T00:00:00.000Z', settledAt: '2026-01-01T00:00:01.000Z',
  initialState: {}, finalState: { n: version }, ...extra,
});
// #endregion helpers

// #region contract
test('load returns the newest run, and null for an unknown session', async () => {
  const store = new MapSessionStore();
  expect(await store.load('job', 's')).toBeNull();

  await store.save('job', 's', run(0));
  await store.save('job', 's', run(1));

  expect((await store.load('job', 's'))?.version).toBe(1);
  expect((await store.loadHistory('job', 's')).map((item) => item.version)).toEqual([0, 1]);
});

test('save refuses a version that is not the next one', async () => {
  const store = new MapSessionStore();
  await expect(store.save('job', 's', run(1))).rejects.toMatchObject({ name: 'ConcurrentModificationError' });

  await store.save('job', 's', run(0));
  await expect(store.save('job', 's', run(0))).rejects.toMatchObject({ name: 'ConcurrentModificationError' });
  await expect(store.save('job', 's', run(2))).rejects.toMatchObject({ name: 'ConcurrentModificationError' });
});

test('what is stored cannot be changed through what was passed in or returned', async () => {
  const store = new MapSessionStore();
  const mine = run(0);
  await store.save('job', 's', mine);
  (mine.finalState as { n: number }).n = 99;
  ((await store.load('job', 's'))!.finalState as { n: number }).n = 98;

  expect((await store.load('job', 's'))!.finalState).toEqual({ n: 0 });
});

test('findRequest returns the newest run of a request', async () => {
  const store = new MapSessionStore();
  await store.save('job', 's', run(0, { requestId: 'a' }));
  await store.save('job', 's', run(1, { requestId: 'a' }));
  await store.save('job', 's', run(2, { requestId: 'b' }));

  expect((await store.findRequest('job', 's', 'a'))?.version).toBe(1);
  expect(await store.findRequest('job', 's', 'nope')).toBeNull();
});

test('a claim is exclusive until it is released or expires', async () => {
  const store = new MapSessionStore();
  const first = await store.claim('job', 's', { ttlMs: 40 });

  expect(first).not.toBeNull();
  expect(await store.claim('job', 's', { ttlMs: 40 })).toBeNull();
  await store.release(first!);
  const second = await store.claim('job', 's', { ttlMs: 20 });
  expect(second).not.toBeNull();
  await wait(40);
  // The second claim expired: the session is free again, and the old lease is worth nothing.
  const third = await store.claim('job', 's', { ttlMs: 1_000 });
  expect(third).not.toBeNull();
  await expect(store.extendClaim(second!, { ttlMs: 1_000 })).rejects.toMatchObject({ name: 'LeaseLostError' });
  // Releasing an old lease must not remove the new owner's claim.
  await store.release(second!);
  expect(await store.claim('job', 's', { ttlMs: 1_000 })).toBeNull();
});

test('a claim says who holds it and how long it still lives', async () => {
  const store = new MapSessionStore();
  expect(await store.claimExpiresIn('job', 's')).toBeNull();

  const lease = await store.claim('job', 's', { ttlMs: 1_000, instanceId: 'worker-a' });
  expect(lease?.instanceId).toBe('worker-a');
  const left = await store.claimExpiresIn('job', 's');
  expect(left).toBeGreaterThan(0);
  expect(left).toBeLessThanOrEqual(1_000);

  await store.release(lease!);
  expect(await store.claimExpiresIn('job', 's')).toBeNull();
});

test('a fenced save is refused when the claim belongs to someone else', async () => {
  const store = new MapSessionStore();
  const stale = await store.claim('job', 's', { ttlMs: 10 });
  await wait(30);
  const owner = await store.claim('job', 's', { ttlMs: 1_000 });

  await expect(store.save('job', 's', run(0), { lease: stale! })).rejects.toMatchObject({ name: 'LeaseLostError' });
  await store.save('job', 's', run(0), { lease: owner! });
  expect((await store.load('job', 's'))?.version).toBe(0);
});
// #endregion contract

// #region with-agent
test('with an agent: turns, a repeated request, a pause and a resume', async () => {
  const store = new MapSessionStore();
  const agent = agentOn(store);

  await agent.run({}, { sessionId: 'chat', requestId: 'r1' });
  const repeat = await agent.run({}, { sessionId: 'chat', requestId: 'r1' });
  expect(repeat.state.log).toEqual(['agent worked']);

  const paused = await agent.run({ ask: true }, { sessionId: 'chat', requestId: 'r2' });
  expect(paused.signal).toBe('$interrupt');
  const done = await agent.resume(true, 'chat', 'q');
  expect(done.state.log).toEqual(['agent worked', 'agent worked']);
  // A late repeat of the first request is found in the history.
  expect((await agent.run({}, { sessionId: 'chat', requestId: 'r1' })).state.log).toEqual(['agent worked']);
});

test('with two agents: busy while claimed, and a stale instance cannot save', async () => {
  const store = new MapSessionStore();

  const slow = agentOn(store, { instanceId: 'a', workMs: 60 }).run({}, { sessionId: 's1' });
  await wait(10);
  const busy = await agentOn(store, { instanceId: 'b' }).run({}, { sessionId: 's1' });
  expect(busy.state.$error?.name).toBe('SessionBusyError');
  // The store has `claimExpiresIn`, so the caller learns how long to wait, in milliseconds.
  expect(busy.state.$error?.['retryAfter']).toBeGreaterThan(0);
  await slow;

  // A's step outlives its claim. B takes over. A's save is fenced off.
  const stale = agentOn(store, { instanceId: 'a', workMs: 150, claimTtlMs: 50 }).run({}, { sessionId: 's2' });
  await wait(90);
  expect((await agentOn(store, { instanceId: 'b', claimTtlMs: 50 }).run({}, { sessionId: 's2' })).signal).toBe('done');
  expect((await stale).state.$error?.name).toBe('LeaseExpiredError');
  expect((await store.load('job', 's2'))?.finalState.log).toEqual(['b worked']);
});
// #endregion with-agent
