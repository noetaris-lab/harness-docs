// #region two-models
import { createAgent, createHarness, field, required } from '@noetaris/harness';
import type { LLM } from '@noetaris/harness-types';

/** One agent, two models: a strong one to plan, a cheap one to write. */
interface Ctx {
  planner: LLM;
  writer: LLM;
}

const harness = createHarness<Ctx>()({
  topic: field<string>({ default: () => '' }),
  outline: field<string>({ default: () => '' }),
  text: field<string>({ default: () => '' }),
})
  .provide('planner', required())
  .provide('writer', required())
  .loop((l) =>
    l
      .start()
      .step('plan', {
        run: async (state, ctx) => {
          const response = await ctx.planner.invoke([{ role: 'user', content: `Outline a text about ${state.topic}.` }], {
            signal: ctx.signal,
          });
          return { outline: response.text };
        },
      })
      .step('write', {
        run: async (state, ctx) => {
          const response = await ctx.writer.invoke([{ role: 'user', content: `Write the text for this outline:\n${state.outline}` }], {
            signal: ctx.signal,
          });
          return { text: response.text };
        },
        route: () => 'done',
      })
      .on('done')
      .end(),
  );

export function createWriterAgent(models: Ctx) {
  return createAgent('writer', harness, models);
}
// #endregion two-models
