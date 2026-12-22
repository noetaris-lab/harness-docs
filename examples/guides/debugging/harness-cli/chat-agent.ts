import { createAgent, createHarness, field, runtime } from '@noetaris/harness';
import type { LLM, Message } from '@noetaris/harness-types';

interface Ctx {
  model: LLM;
}

const harness = createHarness<Ctx>()({
  messages: field<Message[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
})
  // The model is not bound here. Each run must bring it.
  .provide('model', runtime())
  .loop((l) =>
    l
      .start()
      .step('answer', {
        run: async (state, ctx) => {
          const response = await ctx.model.invoke(state.messages, { signal: ctx.signal });
          return { messages: [{ role: 'assistant', content: response.text }] };
        },
        route: () => 'done',
      })
      .on('done')
      .end(),
  );

/** An agent that takes its model at run time, like the first agent of Getting Started. */
export const agent = createAgent('chat', harness, {});
