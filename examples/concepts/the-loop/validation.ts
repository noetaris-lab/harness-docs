import { createAgent, createHarness, field } from '@noetaris/harness';

// #region broken
/** Builds a loop with several mistakes. The harness reports all of them at once. */
export function buildBrokenLoop(): void {
  createHarness()({ count: field<number>({ default: () => 0 }) }).loop((l) =>
    l
      .start()
      .step('count', {
        run: (state) => ({ count: state.count + 1 }),
        route: (state) => (state.count < 3 ? 'again' : 'done'),
      })
      // "again" goes to a step that is never declared, and no signal ends the loop.
      .on('again')
      .to('recount')
      .step('report', { run: () => ({}) }),
  );
}
// #endregion broken

// #region unknown-signal
/** A loop that is valid, with a route that can return a signal nobody handles. */
const harness = createHarness()({ count: field<number>({ default: () => 0 }) }).loop((l) =>
  l
    .start()
    .step('count', {
      run: (state) => ({ count: state.count + 1 }),
      route: (state) => (state.count < 2 ? 'again' : 'finished'),
    })
    .on('again')
    .to('count')
    .on('done')
    .end(),
);
// #endregion unknown-signal

// #region report
/** Defines the broken loop and prints what the harness reports. */
export function reportBrokenLoop(): void {
  try {
    buildBrokenLoop();
  } catch (error) {
    // The error classes are not exported yet, so the sample tests the name.
    if ((error as Error).name !== 'LoopValidationError') throw error;
    console.log((error as Error).message);
  }
}
// #endregion report

// #region run
/** Runs the valid loop until its route returns the signal that nobody handles. */
export async function runUnknownSignal(): Promise<void> {
  try {
    await createAgent('counter', harness, {}).run({}, {});
  } catch (error) {
    console.log(`${(error as Error).name}: ${(error as Error).message}`);
  }
}
// #endregion run
