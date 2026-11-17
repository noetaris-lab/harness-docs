// #region imports
import { createAgent, createHarness, field, runtime } from '@noetaris/harness';
import type { LLM, Message } from '@noetaris/harness-types';
import { pickModel } from './pick-model.ts';
// #endregion imports

// #region harness
// What the steps need. The model is supplied for each run.
interface Ctx {
  model: LLM;
}

const harness = createHarness<Ctx>()({
  // The conversation. The reducer appends new messages to the old ones.
  messages: field<Message[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
})
  .provide('model', runtime())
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
// #endregion harness

// #region run
const agent = createAgent('first-agent', harness, {});

const outcome = await agent.run(
  { messages: [{ role: 'user', content: 'What is an agent harness?' }] },
  { model: await pickModel() },
);

// The outcome state is not typed yet, so the sample casts it.
const messages = outcome.state.messages as Message[];
console.log(`signal: ${outcome.signal}`);
console.log(messages.at(-1)?.content);
// #endregion run
