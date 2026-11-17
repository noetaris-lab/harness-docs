import type { LLM, LLMResponse, Message } from '@noetaris/harness-types';

/**
 * A stand-in model for the simulation: no key, no network, the same answers every time.
 * It "fixes" the cart bug of the sample project in three calls.
 *
 * It decides from the conversation alone and keeps nothing in memory, so it gives the right
 * next answer after a restart of the worker too.
 */
export function createScriptedModel(): LLM {
  const usage = { inputTokens: 10, outputTokens: 5 };
  const use = (id: string, name: string, input: unknown): LLMResponse => ({
    text: '',
    toolCalls: [{ id, name, input }],
    stopReason: 'tool_use',
    usage,
  });

  return {
    invoke: async (messages: Message[]) => {
      const results = messages.filter((message) => message.role === 'tool');
      if (results.length === 0) return use('call-1', 'read_file', { path: 'src/cart.ts' });
      if (results.length === 1) {
        return use('call-2', 'edit_file', {
          path: 'src/cart.ts',
          old_text: 'sum += item.price;',
          new_text: 'sum += item.price * item.quantity;',
        });
      }
      const refused = results.at(-1)?.role === 'tool' && results.at(-1)?.content.startsWith('The user did not allow');
      return {
        text: refused
          ? 'I did not change anything. `total` in src/cart.ts adds `item.price` once per item; it should multiply by `item.quantity`.'
          : 'Fixed. `total` in src/cart.ts now multiplies each price by `item.quantity`.',
        toolCalls: [],
        stopReason: 'end',
        usage,
      };
    },
  };
}
