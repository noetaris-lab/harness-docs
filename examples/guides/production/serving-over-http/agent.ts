import { createAgent, createHarness, field, required, type SessionStore } from '@noetaris/harness';
import type { LLM, Message } from '@noetaris/harness-types';

interface Ctx {
  model: LLM;
}

/** A support agent. A message that mentions a refund needs a person's approval before the answer. */
export function createSupportAgent(model: LLM, store: SessionStore) {
  const harness = createHarness<Ctx>()({
    messages: field<Message[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
  })
    .provide('model', required())
    .store({ session: store })
    .loop((l) =>
      l
        .start()
        .step('answer', {
          run: async (state, ctx) => {
            const last = state.messages.at(-1);
            const text = last?.role === 'user' && typeof last.content === 'string' ? last.content : '';
            if (/refund/i.test(text)) {
              const approved = await ctx.interrupt({ question: 'Approve this refund?', message: text }, 'refund');
              if (approved !== true) return { messages: [{ role: 'assistant', content: 'The refund was not approved.' }] };
            }
            ctx.emit('progress', { message: 'asking the model' });
            const response = await ctx.model.invoke(state.messages, { signal: ctx.signal });
            return { messages: [{ role: 'assistant', content: response.text }] };
          },
          route: () => 'answered',
        })
        .on('answered')
        .end(),
    );
  return createAgent('support', harness, { model });
}
