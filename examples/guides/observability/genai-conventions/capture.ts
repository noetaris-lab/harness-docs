import { createAgent, createHarness, field, required } from '@noetaris/harness';
import { createOtelObserver } from '@noetaris/harness-otel';
import { genai } from '@noetaris/harness-otel-genai';
import { runTool, type LLM, type Message, type Tool } from '@noetaris/harness-types';
import type { Tracer } from '@opentelemetry/api';

const lookUpOrder: Tool = {
  name: 'look_up_order',
  description: 'Looks up the state of an order.',
  inputSchema: { type: 'object', properties: { orderId: { type: 'string' } }, required: ['orderId'] },
};

function lookUp(failure?: Error) {
  if (failure) throw failure;
  return { orderId: 'A-17', state: 'shipped' };
}

/** A one-step agent: it asks the model, and runs the tool calls the model asks for. */
export function createOrderAgent(model: LLM, options: { captureToolIO: boolean; failTool?: Error }) {
  const harness = createHarness<{ model: LLM }>()({
    messages: field<Message[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
    results: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
  })
    .provide('model', required())
    .loop((l) =>
      l
        .start()
        .step('answer', {
          run: async (state, ctx) => {
            const response = await ctx.model.invoke(state.messages, { tools: [lookUpOrder], system: 'You are a shop assistant.' });
            const results: string[] = [];
            for (const call of response.toolCalls) {
              // #region tool-capture
              // The tool's side of the switch: put the arguments and the result on its events.
              const result = await runTool(ctx, call, async () => lookUp(options.failTool), {
                captureIO: options.captureToolIO,
              });
              // #endregion tool-capture
              results.push(JSON.stringify(result));
            }
            return { results };
          },
          route: () => 'done',
        })
        .on('done')
        .end(),
    );
  return createAgent('orders', harness, { model });
}

// #region observer
/** An observer that also records content. Use it only where traces may hold such data. */
export function createCapturingObserver(tracer: Tracer) {
  return createOtelObserver(tracer, {
    extensions: [
      genai({
        captureInputs: true, // request messages, tool definitions, system prompt
        captureOutputs: true, // the model's response
        captureToolIO: true, // tool arguments and results
        maxContentLength: 200, // cut every string in the content after 200 characters
      }),
    ],
  });
}
// #endregion observer
