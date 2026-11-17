import { createAgent, createHarness, field, required } from '@noetaris/harness';
import type { LLM, Message } from '@noetaris/harness-types';

// #region model
// Anything with an `invoke` method of the right shape is a model. This one needs no
// provider, no adapter package and no network: it repeats the last message in capitals.
const shout: LLM = {
  invoke: async (messages) => {
    const last = messages.at(-1);
    const text = last?.role === 'user' && typeof last.content === 'string' ? last.content : '';
    return {
      text: text.toUpperCase(),
      toolCalls: [],
      stopReason: 'end',
      usage: { inputTokens: text.length, outputTokens: text.length },
    };
  },
};
// #endregion model

// #region harness
interface Ctx {
  model: LLM;
}

const harness = createHarness<Ctx>()({
  messages: field<Message[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
})
  .provide('model', required())
  .loop((l) =>
    l
      .start()
      .step('answer', {
        // The step calls the model. The harness only calls the step.
        run: async (state, ctx) => {
          const response = await ctx.model.invoke(state.messages, { signal: ctx.signal });
          return { messages: [{ role: 'assistant', content: response.text }] };
        },
        route: () => 'done',
      })
      .on('done')
      .end(),
  );
// #endregion harness

// #region run
export async function main(): Promise<void> {
  // The harness learns about the model only here, as a value for the slot `model`.
  const agent = createAgent('echo', harness, { model: shout });

  const outcome = await agent.run({ messages: [{ role: 'user', content: 'hello, harness' }] }, {});
  const messages = outcome.state.messages as Message[];
  console.log(messages.at(-1)?.content);
}
// #endregion run
