// #region agent
import { createAgent, createHarness, field } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';

const store = new InMemorySessionStore();

const harness = createHarness()({
  items: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
  confirmed: field<boolean>({ default: () => false }),
})
  .store({ session: store })
  .loop((l) =>
    l
      .start()
      .step('collect', { run: () => ({}) })
      .step('confirm', {
        // Orders with three or more items need a yes from a person.
        run: async (state, ctx) => ({
          confirmed: state.items.length < 3 || (await ctx.interrupt(`Order ${state.items.length} items?`, 'confirm')) === true,
        }),
        route: (state) => (state.confirmed ? 'ordered' : 'cancelled'),
      })
      .on('ordered')
      .end()
      .on('cancelled')
      .end(),
  );

const agent = createAgent('shop', harness, {});
// #endregion agent

// #region phases
export async function phases(): Promise<void> {
  const show = async (when: string) => console.log(`${when.padEnd(30)} ${JSON.stringify(await agent.status('cart-1'))}`);

  await show('before the first run');

  const first = agent.run({ items: ['tea'] }, { sessionId: 'cart-1' });
  await show('while turn 1 is working');
  await first;
  await show('after turn 1');

  await agent.run({ items: ['cup', 'spoon'] }, { sessionId: 'cart-1' });
  await show('after turn 2 asked a question');

  await agent.resume(true, 'cart-1', 'confirm');
  await show('after the answer');
}
// #endregion phases

// #region history
export async function history(): Promise<void> {
  // Every save of the session, oldest first.
  const runs = await store.loadHistory('shop', 'cart-1');
  for (const run of runs) {
    const items = (run.finalState.items as string[]).join(', ');
    const answers = JSON.stringify(run.finalState.$interruptResponses);
    console.log(
      `version ${run.version}  ${run.phase.padEnd(9)} signal: ${String(run.signal ?? '-').padEnd(10)} items: ${items.padEnd(16)} answers: ${answers}`,
    );
  }
}
// #endregion history

// #region branch
export async function branch(): Promise<void> {
  // A new session that starts from the state after turn 1, the oldest stored run.
  const runs = await store.loadHistory('shop', 'cart-1');
  const afterTurn1 = runs[0]!;
  const copy = await store.branch('shop', 'cart-1', afterTurn1.runId);
  const outcome = await agent.run({ items: ['honey'] }, { sessionId: copy });
  console.log(`branch: signal ${outcome.signal}, items: ${(outcome.state.items).join(', ')}`);
  console.log(`original: items: ${((await store.load('shop', 'cart-1'))!.finalState.items as string[]).join(', ')}`);
}
// #endregion branch

// #region running
/** With `checkpoint: 'step'`, a run in progress is visible to other instances: each finished step is saved. */
export async function running(): Promise<void> {
  let release = () => {};
  const slow = createHarness()({ done: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }) })
    .store({ session: new InMemorySessionStore() })
    .loop((l) =>
      l
        .start()
        .step('prepare', { run: () => ({ done: ['prepare'] }) })
        .step('wait', { run: () => new Promise<{ done: string[] }>((finish) => (release = () => finish({ done: ['wait'] }))) })
        .step('finish', { run: () => ({ done: ['finish'] }), route: () => 'done' })
        .on('done')
        .end(),
    );
  const worker = createAgent('slow', slow, {}, { checkpoint: 'step', instanceId: 'worker-1' });
  // Another instance on the same store: it only knows what was saved.
  const other = createAgent('slow', slow, {}, { checkpoint: 'step', instanceId: 'worker-2' });

  const run = worker.run({}, { sessionId: 'job-1' });
  await new Promise((tick) => setTimeout(tick, 20));
  console.log(`the worker itself:  ${JSON.stringify(await worker.status('job-1'))}`);
  const status = await other.status('job-1');
  console.log(`another instance:   ${JSON.stringify({ ...status, checkpointedAt: 'a timestamp' })}`);
  release();
  await run;
  console.log(`at the end:         ${JSON.stringify(await other.status('job-1'))}`);
}
// #endregion running
