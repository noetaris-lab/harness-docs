import { createAgent, createHarness, field } from '@noetaris/harness';

// #region framework
const harness = createHarness()({
  log: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
}).loop((l) =>
  l
    .start()
    .step('work', {
      run: () => {
        throw new Error('the disk is full');
      },
    })
    // The error step reads what was thrown from the framework field `$error`.
    .step('recover', {
      run: (state) => ({
        log: [`recovered from: ${state.$error?.message}`],
        // A step cannot write a framework field. This made-up answer is ignored.
        $interruptResponses: { approve: true },
      }),
      route: () => 'recovered',
    })
    .on('recovered')
    .end()
    .onError('recover'),
);
// #endregion framework

// #region run
export async function main(): Promise<void> {
  const outcome = await createAgent('worker', harness, {}).run({}, {});
  console.log(`signal: ${outcome.signal}`);
  console.log(`log: ${JSON.stringify(outcome.state.log)}`);
  console.log(`framework fields in the outcome: ${Object.keys(outcome.state).filter((key) => key.startsWith('$')).join(', ')}`);
  console.log(`$error in the outcome: ${JSON.stringify(outcome.state.$error)}`);
  console.log(`$interruptResponses in the outcome: ${JSON.stringify(outcome.state.$interruptResponses)}`);
}
// #endregion run
