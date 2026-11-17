// #region harness
import { createAgent, createHarness, field, required } from '@noetaris/harness';
import type { LLM } from '@noetaris/harness-types';

interface Ctx {
  model: LLM;
  /** Whether the step hands the run's signal to the model call. */
  forwardSignal: boolean;
  /** A time limit for the model call, in milliseconds. 0: none. */
  timeoutMs: number;
}

const harness = createHarness<Ctx>()({
  answer: field<string>({ default: () => '' }),
  saved: field<boolean>({ default: () => false }),
})
  .provide('model', required())
  .provide('forwardSignal', required())
  .provide('timeoutMs', required())
  .loop((l) =>
    l
      .start()
      .step('ask', {
        run: async (_state, ctx) => {
          // The harness never passes ctx.signal to the model. The step decides.
          const signals: AbortSignal[] = [];
          if (ctx.forwardSignal) signals.push(ctx.signal);
          if (ctx.timeoutMs > 0) signals.push(AbortSignal.timeout(ctx.timeoutMs));
          const response = await ctx.model.invoke(
            [{ role: 'user', content: 'Tell me a long story.' }],
            signals.length > 0 ? { signal: AbortSignal.any(signals) } : {},
          );
          return { answer: response.text };
        },
      })
      .step('save', {
        run: () => ({ saved: true }),
        route: () => 'done',
      })
      .on('done')
      .end(),
  );
// #endregion harness

// #region scenario
export interface Scenario {
  name: string;
  forwardSignal: boolean;
  timeoutMs?: number;
  /** Stops the run this many milliseconds after it started. */
  stopAfterMs?: number;
  /** Uses the `signal` resource instead of `handle.stop()`. */
  viaSignalResource?: boolean;
}

/** Runs one scenario and prints how the run ended. The model call takes about 200 ms. */
export async function runScenario(model: LLM, scenario: Scenario): Promise<void> {
  const agent = createAgent('storyteller', harness, {
    model,
    forwardSignal: scenario.forwardSignal,
    timeoutMs: scenario.timeoutMs ?? 0,
  });
  const controller = new AbortController();
  const started = Date.now();

  const run = agent.run({}, scenario.viaSignalResource ? { signal: controller.signal } : {});
  if (scenario.stopAfterMs !== undefined) {
    setTimeout(() => (scenario.viaSignalResource ? controller.abort() : run.stop()), scenario.stopAfterMs);
  }
  const outcome = await run;

  const error = outcome.state.$error as Error | null;
  const waited = Date.now() - started < 150 ? 'cut short' : 'ran to its end';
  console.log(
    `${scenario.name}\n` +
      `  signal: ${outcome.signal}${error ? `, $error: ${error.name}` : ''}\n` +
      `  model call: ${waited}, step save ran: ${outcome.state.saved}`,
  );
}
// #endregion scenario

// #region scenarios
export const scenarios: Scenario[] = [
  { name: 'no stop', forwardSignal: true },
  { name: 'stop(), the step forwards ctx.signal', forwardSignal: true, stopAfterMs: 40 },
  { name: 'stop(), the step does not forward ctx.signal', forwardSignal: false, stopAfterMs: 40 },
  { name: 'the signal resource is aborted, the step forwards ctx.signal', forwardSignal: true, stopAfterMs: 40, viaSignalResource: true },
  { name: 'a time limit of 40 ms on the model call', forwardSignal: true, timeoutMs: 40 },
];
// #endregion scenarios
