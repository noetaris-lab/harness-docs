import { createAgent, createHarness, field, type Observer } from '@noetaris/harness';

// #region loop
// A loop with no model in it: write a text, check its length, shorten it until it fits.
const harness = createHarness()({
  text: field<string>({ default: () => '' }),
  attempts: field<number>({ default: () => 0 }),
}).loop((l) =>
  l
    .start()
    // 1. Work only. No route: the run goes on to the next declared step.
    .step('draft', {
      run: (state) => ({ text: state.text.trim(), attempts: 0 }),
    })
    // 2. Decision only. No run: the step looks at the state and names what it sees.
    .step('check', {
      route: (state) => {
        if (state.text.length <= 20) return 'fits';
        return state.attempts < 3 ? 'too_long' : 'gave_up';
      },
    })
    .on('too_long')
    .to('shorten')
    .on('fits')
    .end()
    .on('gave_up')
    .end()
    // 3. Work, then a fixed next step: back to the check.
    .step('shorten', {
      run: (state) => ({
        text: state.text.split(' ').slice(0, -1).join(' '),
        attempts: state.attempts + 1,
      }),
    })
    .next('check'),
);
// #endregion loop

// #region run
export async function main(): Promise<void> {
  const agent = createAgent('editor', harness, {});

  // Prints each step as it settles: its name, the signal of its route, and where the run goes.
  const printer: Observer = {
    onStepSettled: (ctx, event) => {
      const next = event.next.kind === 'step' ? event.next.name : event.next.kind;
      console.log(`${ctx.stepName.padEnd(8)} signal: ${String(event.signal ?? '-').padEnd(9)} next: ${next}`);
    },
  };

  const outcome = await agent.run({ text: 'a loop is a graph of steps and signals' }, { observer: printer });

  console.log(`ended with "${outcome.signal}": ${JSON.stringify(outcome.state.text)}`);
}
// #endregion run
