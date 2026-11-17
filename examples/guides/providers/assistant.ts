// #region agent
import { createAgent, createHarness, field, required } from '@noetaris/harness';
import type { LLM, Message } from '@noetaris/harness-types';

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
        run: async (state, ctx) => {
          const response = await ctx.model.invoke(state.messages, {
            system: 'You are a helpful assistant. Answer in one sentence.',
            signal: ctx.signal,
          });
          return { messages: [{ role: 'assistant', content: response.text }] };
        },
        route: () => 'done',
      })
      .on('done')
      .end(),
  );

/** The same agent for every provider. Only the model differs. */
export function createAssistant(model: LLM) {
  return createAgent('assistant', harness, { model });
}
// #endregion agent

// #region ask
/** Asks one question and prints the answer. */
export async function ask(model: LLM, question: string): Promise<void> {
  const outcome = await createAssistant(model).run({ messages: [{ role: 'user', content: question }] }, {});
  if (outcome.signal === '$error') throw outcome.state.$error;
  const messages = outcome.state.messages as Message[];
  const last = messages.at(-1);
  console.log(last?.role === 'assistant' ? last.content : '');
}
// #endregion ask
