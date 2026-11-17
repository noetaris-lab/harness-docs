import { createAgent, createHarness, field, required } from '@noetaris/harness';
import type { LLM, Message } from '@noetaris/harness-types';

/** What the steps get besides the state: the model, and the system prompt of this agent. */
interface Ctx {
  model: LLM;
  prompt: string;
}

const harness = createHarness<Ctx>()({
  messages: field<Message[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
})
  .provide('model', required())
  // `required()`: every agent built on this harness must give a prompt.
  .provide('prompt', required())
  .loop((l) =>
    l
      .start()
      .step('answer', {
        run: async (state, ctx) => {
          const response = await ctx.model.invoke(state.messages, { system: ctx.prompt, signal: ctx.signal });
          return { messages: [{ role: 'assistant', content: response.text }] };
        },
        route: () => 'done',
      })
      .on('done')
      .end(),
  );

/** Two agents on one harness. Only the prompt differs. */
export function createAgents(model: LLM) {
  return {
    support: createAgent('support', harness, { model, prompt: 'You are a support assistant for a bike shop.' }),
    sales: createAgent('sales', harness, { model, prompt: 'You help customers choose a bike.' }),
  };
}
