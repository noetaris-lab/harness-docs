import { createAgent, createHarness, field, required } from '@noetaris/harness';
import { runTool, type LLM, type Message, type Tool } from '@noetaris/harness-types';

// #region tools
/** A tool: what the model reads, and the function your code runs. */
export interface AgentTool {
  definition: Tool;
  run(input: unknown): Promise<string>;
}

export const weatherTools: Record<string, AgentTool> = {
  get_weather: {
    definition: {
      name: 'get_weather',
      description: 'Get the weather of a city right now.',
      inputSchema: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] },
    },
    run: async (input) => {
      const { city } = input as { city?: string };
      if (!city) throw new Error('city is missing');
      return city === 'Hanoi' ? 'Rain, 24°C' : 'Sun, 18°C';
    },
  },
};
// #endregion tools

interface Ctx {
  model: LLM;
  tools: Record<string, AgentTool>;
}

/** How many times one turn may call the model. */
export const MAX_ROUNDS = 8;

// #region loop
const harness = createHarness<Ctx>()({
  messages: field<Message[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
  rounds: field<number>({ default: () => 0 }),
})
  .provide('model', required())
  .provide('tools', required())
  .loop((l) =>
    l
      .start()
      // 1. Ask the model. Offer it the tool definitions.
      .step('think', {
        run: async (state, ctx) => {
          const response = await ctx.model.invoke(state.messages, {
            tools: Object.values(ctx.tools).map((tool) => tool.definition),
            signal: ctx.signal,
          });
          // Keep the tool calls in the conversation. The model must see them next to the results.
          const message: Message = { role: 'assistant', content: response.text };
          if (response.toolCalls.length > 0) message.toolCalls = response.toolCalls;
          return { messages: [message], rounds: state.rounds + 1 };
        },
        // 2. Decide: tools, an answer, or too many rounds.
        route: (state) => {
          const last = state.messages.at(-1);
          const wantsTools = last?.role === 'assistant' && last.toolCalls !== undefined;
          if (!wantsTools) return 'answer';
          return state.rounds >= MAX_ROUNDS ? 'too_many_rounds' : 'use_tools';
        },
      })
      .on('use_tools')
      .to('act')
      .on('answer')
      .end()
      .on('too_many_rounds')
      .end()
      // 3. Run the tools, and answer each call with a tool message.
      .step('act', {
        run: async (state, ctx) => {
          const last = state.messages.at(-1);
          const calls = last?.role === 'assistant' ? (last.toolCalls ?? []) : [];

          const results = await Promise.all(
            calls.map(async (call): Promise<Message> => {
              let content: string;
              try {
                const tool = ctx.tools[call.name];
                if (tool === undefined) throw new Error(`unknown tool: ${call.name}`);
                // runTool reports the call to observers: "tool.call" before, "tool.result" after.
                content = await runTool(ctx, call, () => tool.run(call.input));
              } catch (error) {
                // A failed tool is an answer for the model, not the end of the run.
                content = `Error: ${error instanceof Error ? error.message : String(error)}`;
              }
              return { role: 'tool', toolCallId: call.id, content };
            }),
          );
          return { messages: results };
        },
      })
      // 4. Back to the model, with the results.
      .next('think'),
  );
// #endregion loop

export function createToolAgent(model: LLM, tools: Record<string, AgentTool>) {
  return createAgent('tool-agent', harness, { model, tools });
}
