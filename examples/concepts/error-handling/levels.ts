// #region shared
import { createAgent, createHarness, field, type Observer, type SessionStore } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';

/** A piece of work that fails the first `failures` times it is called. */
function flaky(failures: number) {
  let calls = 0;
  return () => {
    calls += 1;
    if (calls <= failures) throw new Error(`the service is down (try ${calls})`);
    return `ok after ${calls} tries`;
  };
}

const schema = {
  result: field<string>({ default: () => '' }),
  tries: field<number>({ default: () => 0 }),
  problem: field<string | null>({ default: () => null }),
};
// #endregion shared

// #region unhandled
/** 1. Nothing handles the error: the run pauses. Running the session again runs the step again. */
export async function unhandled(): Promise<void> {
  const work = flaky(1);
  const harness = createHarness()(schema)
    .store({ session: new InMemorySessionStore() })
    .loop((l) =>
      l.start().step('work', { run: () => ({ result: work() }), route: () => 'done' }).on('done').end(),
    );
  const agent = createAgent('unhandled', harness, {});

  const first = await agent.run({}, { sessionId: 's1' });
  console.log(`first run:  signal ${first.signal}, $error: ${first.state.$error?.message}`);
  console.log(`status:     ${JSON.stringify(await agent.status('s1'))}`);
  const second = await agent.run({}, { sessionId: 's1' });
  console.log(`second run: signal ${second.signal}, result: ${second.state.result}`);
}
// #endregion unhandled

// #region route
/** 2. The step's own route handles it: `optin: '$error'` lets the route see the error. */
export async function handledByRoute(): Promise<void> {
  const work = flaky(2);
  const harness = createHarness()(schema).loop((l) =>
    l
      .start()
      .step('work', {
        optin: '$error',
        run: () => ({ result: work() }),
        // Called after a success and after a failure.
        route: (state) => {
          if (state.$error === null) return 'done';
          // `tries` is the number of failed attempts before this one.
          return state.tries < 3 ? 'again' : 'failed';
        },
      })
      .on('again')
      .to('count')
      .on('done')
      .end()
      .on('failed')
      .end()
      // A failed step returns no update, so it cannot count its own failures. A small step does.
      .step('count', { run: (state) => ({ tries: state.tries + 1 }) })
      .next('work'),
  );

  const outcome = await createAgent('route', harness, {}).run({}, {});
  console.log(
    `signal ${outcome.signal}, result: ${outcome.state.result}, failed tries: ${outcome.state.tries}, $error: ${outcome.state.$error}`,
  );
}
// #endregion route

// #region on-error
/** 3. One error step for the whole loop. */
export async function handledByLoop(): Promise<void> {
  const work = flaky(5);
  const harness = createHarness()(schema).loop((l) =>
    l
      .start()
      .step('work', { run: () => ({ result: work() }) })
      .step('publish', { run: () => ({}), route: () => 'done' })
      .on('done')
      .end()
      .step('recover', {
        run: (state) => ({ problem: state.$error?.message ?? 'unknown' }),
        route: () => 'failed',
      })
      .on('failed')
      .end()
      .onError('recover'),
  );

  const outcome = await createAgent('loop', harness, {}).run({}, {});
  console.log(`signal ${outcome.signal}, problem: ${outcome.state.problem}, $error: ${outcome.state.$error}`);
}
// #endregion on-error

// #region around
/** 4. Errors around the run: a store that cannot save, an observer that throws. */
export async function aroundTheRun(): Promise<void> {
  const memory = new InMemorySessionStore();
  const brokenStore: SessionStore = {
    load: (agentId, sessionId) => memory.load(agentId, sessionId),
    save: async () => {
      throw new Error('the database is not reachable');
    },
  };
  const brokenObserver: Observer = {
    onStepStart: () => {
      throw new Error('the metrics client crashed');
    },
  };
  const harness = createHarness()(schema)
    .store({ session: brokenStore })
    .loop((l) => l.start().step('work', { run: () => ({ result: 'ok' }), route: () => 'done' }).on('done').end());
  const agent = createAgent('around', harness, {});

  const outcome = await agent.run(
    {},
    {
      sessionId: 's1',
      observer: brokenObserver,
      onObserverError: (error: unknown) => console.log(`observer error reported: ${(error as Error).message}`),
      events: {
        onStoreError: (error: unknown, phase: string) =>
          console.log(`store error reported (${phase}): ${(error as Error).message}`),
      },
    },
  );
  console.log(`signal ${outcome.signal}, result: ${outcome.state.result}`);
}
// #endregion around
