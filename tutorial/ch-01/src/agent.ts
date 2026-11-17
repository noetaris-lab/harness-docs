// #region imports
import { createAgent, createHarness, field, runtime } from '@noetaris/harness';
import type { LLM, Message } from '@noetaris/harness-types';
// #endregion imports

// #region prompt
const SYSTEM_PROMPT = `You are a coding agent that works in a terminal.
Answer questions about code. Be short and exact.
When you show code, show only the lines that matter.`;
// #endregion prompt

// #region ctx
/** What the steps need. The caller supplies the model for each run. */
interface Ctx {
  model: LLM;
}
// #endregion ctx

// #region harness
const harness = createHarness<Ctx>()({
  // The conversation so far. An update is appended to it.
  messages: field<Message[]>({
    default: () => [],
    reduce: (all, more) => [...all, ...more],
  }),
})
  .provide('model', runtime())
  .loop((l) =>
    l
      .start()
      .step('think', {
        run: async (state, ctx) => {
          const response = await ctx.model.invoke(state.messages, {
            system: SYSTEM_PROMPT,
            signal: ctx.signal,
          });
          return { messages: [{ role: 'assistant', content: response.text }] };
        },
        route: () => 'answer',
      })
      .on('answer')
      .end(),
  );
// #endregion harness

// #region agent
export const agent = createAgent('coding-agent', harness, {});
// #endregion agent
