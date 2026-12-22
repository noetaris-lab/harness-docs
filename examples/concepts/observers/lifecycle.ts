// #region loop
import { createAgent, createHarness, field, type Observer } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';

const store = new InMemorySessionStore();

const harness = createHarness()({
  count: field<number>({ default: () => 0 }),
  approved: field<boolean>({ default: () => false }),
})
  .store({ session: store })
  .loop((l) =>
    l
      .start()
      .step('count', {
        run: async (state, ctx) => {
          // An event of your own: a name and any payload.
          ctx.emit('progress', { message: 'counting' });
          // A piece of work that observers can wrap, for example in a span.
          const counted = await ctx.within('db.query', { table: 'items' }, async () => 3);
          return { count: state.count + counted };
        },
      })
      .step('approve', {
        run: async (_state, ctx) => ({ approved: (await ctx.interrupt('Publish the count?', 'publish')) === true }),
        route: () => 'done',
      })
      .on('done')
      .end(),
  );
// #endregion loop

// #region observer
/** An observer that prints every hook, in the order the harness calls them. */
export const printer: Observer = {
  onRunStart: (ctx) => console.log(`onRunStart     ${ctx.agentId}`),
  onStepStart: (ctx) => console.log(`onStepStart    ${ctx.stepName}`),
  wrap: async (ctx, scope, fn) => {
    const what = scope.kind === 'step' ? `step ${ctx.stepName}` : `${scope.type} in ${ctx.stepName}`;
    console.log(`wrap: enter    ${what}`);
    try {
      return await fn();
    } finally {
      console.log(`wrap: exit     ${what}`);
    }
  },
  onEvent: (ctx, name, payload) => console.log(`onEvent        ${name} ${JSON.stringify(payload)} in ${ctx.stepName}`),
  onStepEnd: (ctx) => console.log(`onStepEnd      ${ctx.stepName}`),
  onInterrupt: (ctx, event) => console.log(`onInterrupt    ${event.interruptId} in ${ctx.stepName}`),
  onStepSettled: (ctx, event) =>
    console.log(`onStepSettled  ${ctx.stepName}: ${event.outcome}, next: ${event.next.kind === 'step' ? event.next.name : event.next.kind}`),
  onRunEnd: (_ctx, event) => console.log(`onRunEnd       signal ${event.signal}`),
};
// #endregion observer

// #region hooks
export async function hooks(): Promise<void> {
  const agent = createAgent('counter', harness, {}, { observer: printer });
  await agent.run({}, { sessionId: 'hooks' });
}
// #endregion hooks

// #region three-ways
/** The same run, watched in the two lighter ways: `events` and `listeners`. */
export async function callbacks(): Promise<void> {
  const agent = createAgent('counter', harness, {});
  await agent.run(
    {},
    {
      sessionId: 'callbacks',
      // Points of this run, fixed by the harness.
      events: {
        onBeforeStep: (name) => console.log(`events.onBeforeStep  ${name}`),
        onAfterStep: (name, state) => console.log(`events.onAfterStep   ${name} count=${state.count}`),
        onInterrupt: (prompt, id) => console.log(`events.onInterrupt   ${id}: ${prompt}`),
        onComplete: () => console.log('events.onComplete'),
      },
      // Events that steps emit, by name.
      listeners: {
        progress: (payload) => console.log(`listeners.progress   ${JSON.stringify(payload)}`),
      },
    },
  );
}
// #endregion three-ways

// #region links
/** Shows how each run of a session points to the run before it. */
export async function links(): Promise<void> {
  const names = new Map<string, string>();
  const nameOf = (runId: string) => names.get(runId) ?? 'an unknown run';
  const linker: Observer = {
    onRunStart: (ctx) => {
      names.set(ctx.runId, `run ${names.size + 1}`);
      // At most one of the three fields is set. It names the run that came before this one.
      let from = 'no earlier run';
      if (ctx.resumedFrom) {
        from = `resumedFrom ${nameOf(ctx.resumedFrom.runId)}, carrier ${JSON.stringify(ctx.resumedFrom.carrier)}`;
      } else if (ctx.continuedFrom) {
        from = `continuedFrom ${nameOf(ctx.continuedFrom.runId)}`;
      } else if (ctx.branchedFrom) {
        from = `branchedFrom ${nameOf(ctx.branchedFrom.runId)} of session ${ctx.branchedFrom.sessionId}`;
      }
      // A branched session has a generated id, so the sample prints a fixed name for it.
      const session = ctx.sessionId.startsWith('links') ? ctx.sessionId : 'the branch';
      console.log(`${nameOf(ctx.runId)} on ${session}: ${from}`);
    },
    // Strings to keep with the run. The next run gets them as `carrier`.
    carry: (ctx) => ({ note: `left by ${nameOf(ctx.runId)}` }),
  };
  const agent = createAgent('counter', harness, {}, { observer: linker });

  // agent.run returns a handle at once. The handle has the runId; awaiting it gives the outcome.
  const first = agent.run({}, { sessionId: 'links' }); // pauses on the question
  await first;
  await agent.resume(true, 'links', 'publish'); // continues the paused run
  const turn2 = agent.run({}, { sessionId: 'links' }); // a new turn, pauses again
  await turn2;
  const copy = await store.branch('counter', 'links', first.runId);
  await agent.run({}, { sessionId: copy }); // the first run of the branched session
}
// #endregion links
