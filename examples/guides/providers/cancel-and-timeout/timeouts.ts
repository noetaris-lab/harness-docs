// #region step
import { createAgent, createHarness, field, required } from '@noetaris/harness';
import type { LLM, Message } from '@noetaris/harness-types';

interface Ctx {
  model: LLM;
  /** The time limit for one model call, in milliseconds. */
  callTimeoutMs: number;
}

const harness = createHarness<Ctx>()({
  messages: field<Message[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
  problem: field<string | null>({ default: () => null }),
})
  .provide('model', required())
  .provide('callTimeoutMs', required())
  .loop((l) =>
    l
      .start()
      .step('answer', {
        run: async (state, ctx) => {
          try {
            const response = await ctx.model.invoke(state.messages, {
              // The call ends when the run is stopped, or when it takes too long.
              signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(ctx.callTimeoutMs)]),
            });
            return { messages: [{ role: 'assistant', content: response.text }], problem: null };
          } catch (error) {
            // The run was stopped: no update. The route ends the turn as "stopped".
            if (ctx.signal.aborted) return { problem: 'stopped' };
            // The call was too slow: name the problem, and let the route decide.
            if ((error as Error).name === 'TimeoutError') return { problem: 'timeout' };
            throw error;
          }
        },
        route: (state) => state.problem ?? 'done',
      })
      .on('done')
      .end()
      .on('stopped')
      .end()
      .on('timeout')
      .end(),
  );

/** `callTimeoutMs` is the time limit for one model call. */
export function createAnswerAgent(model: LLM, callTimeoutMs: number) {
  return createAgent('answer', harness, { model, callTimeoutMs });
}
// #endregion step

// #region stop
/** Starts a turn and stops it after `ms` milliseconds, as a cancel button would. */
export async function runAndStop(model: LLM, ms: number) {
  const run = createAnswerAgent(model, 10_000).run({ messages: [{ role: 'user', content: 'A long question' }] }, {});
  setTimeout(() => run.stop(), ms);
  return run;
}
// #endregion stop

// #region deadline
/** Gives a whole turn a deadline: the run is stopped when the time is over. */
export async function runWithDeadline(model: LLM, ms: number) {
  return createAnswerAgent(model, 10_000).run(
    { messages: [{ role: 'user', content: 'A long question' }] },
    { signal: AbortSignal.timeout(ms) },
  );
}
// #endregion deadline
