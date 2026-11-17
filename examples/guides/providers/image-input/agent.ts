import { createAgent, createHarness, field, required } from '@noetaris/harness';
import type { LLM, Message } from '@noetaris/harness-types';
import { toModelMessage, type StoredUserMessage } from './images.ts';

/** What the state holds: user messages in the small form, all other messages as they are. */
export type StoredMessage = StoredUserMessage | Exclude<Message, { role: 'user' }>;

interface Ctx {
  model: LLM;
}

const harness = createHarness<Ctx>()({
  messages: field<StoredMessage[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
})
  .provide('model', required())
  .loop((l) =>
    l
      .start()
      .step('answer', {
        run: async (state, ctx) => {
          // Build the full messages for this call only. They are not returned, so they are not stored.
          const messages = await Promise.all(
            state.messages.map((message) => (message.role === 'user' ? toModelMessage(message) : message)),
          );
          const response = await ctx.model.invoke(messages, { signal: ctx.signal });
          return { messages: [{ role: 'assistant', content: response.text }] };
        },
        route: () => 'done',
      })
      .on('done')
      .end(),
  );

export function createImageAgent(model: LLM) {
  return createAgent('image-assistant', harness, { model });
}
