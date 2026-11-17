import { createAgent, createHarness, field, required, runtime } from '@noetaris/harness';
import { runTool, type LLM, type Message } from '@noetaris/harness-types';
import { createTools, type Toolbox } from './tools.ts';

// #region prompt
const SYSTEM_PROMPT = `You are a coding agent that works in a terminal, inside the user's project.
Use the tools to list, read and search the project files before you answer.
Never guess what a file contains: read it.
Be short and exact. When you show code, show only the lines that matter.`;
// #endregion prompt

// #region ctx
/** What the steps need. */
interface Ctx {
  /** The caller supplies the model for each run. */
  model: LLM;
  /** The tools of one project folder, fixed when the agent is created. */
  tools: Toolbox;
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
  .provide('tools', required())
  .loop((l) =>
    l
      .start()
      // #region think
      .step('think', {
        run: async (state, ctx) => {
          const response = await ctx.model.invoke(state.messages, {
            system: SYSTEM_PROMPT,
            tools: ctx.tools.definitions,
            signal: ctx.signal,
          });
          // Keep the tool calls in the conversation: the model must see them next to the results.
          const message: Message = { role: 'assistant', content: response.text };
          if (response.toolCalls.length > 0) message.toolCalls = response.toolCalls;
          return { messages: [message] };
        },
        route: (state) => {
          const last = state.messages.at(-1);
          return last?.role === 'assistant' && last.toolCalls ? 'use_tools' : 'answer';
        },
      })
      .on('use_tools')
      .to('action')
      .on('answer')
      .end()
      // #endregion think
      // #region action
      .step('action', {
        run: async (state, ctx) => {
          const last = state.messages.at(-1);
          const calls = last?.role === 'assistant' ? (last.toolCalls ?? []) : [];

          const results: Message[] = [];
          for (const call of calls) {
            let content: string;
            try {
              content = await runTool(ctx, call, () => ctx.tools.run(call.name, call.input), {
                captureIO: true,
              });
            } catch (error) {
              // A failed tool is not a failed run. Tell the model, so it can try something else.
              content = `Error: ${error instanceof Error ? error.message : String(error)}`;
            }
            results.push({ role: 'tool', toolCallId: call.id, content });
          }
          return { messages: results };
        },
      })
      .next('think'),
      // #endregion action
  );
// #endregion harness

// #region agent
/** Creates the agent for one project folder. */
export function createCodingAgent(root: string) {
  return createAgent('coding-agent', harness, { tools: createTools(root) });
}
// #endregion agent
