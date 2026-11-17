import { createAgent, createHarness, field, required, type SessionStore } from '@noetaris/harness';
import { runTool, type LLM, type Message } from '@noetaris/harness-types';

interface Ctx {
  model: LLM;
  /** Sends the reply to the customer. A resource, so that a test can replace it. */
  sendMail: (to: string, text: string) => Promise<void>;
}

export const schema = {
  email: field<string>({ default: () => '' }),
  message: field<string>({ default: () => '' }),
  category: field<string>({ default: () => '' }),
  reply: field<string>({ default: () => '' }),
  sent: field<boolean>({ default: () => false }),
};

/** A support agent: classify the message, write a reply, let a person check refunds, send. */
export function createTriageHarness(store?: SessionStore) {
  const builder = createHarness<Ctx>()(schema).provide('model', required()).provide('sendMail', required());
  return (store ? builder.store({ session: store }) : builder).loop((l) =>
    l
      .start()
      .step('classify', {
        run: async (state, ctx) => {
          const prompt: Message[] = [{ role: 'user', content: `Answer with one word, refund or question: ${state.message}` }];
          const response = await ctx.model.invoke(prompt, { signal: ctx.signal });
          return { category: response.text.trim().toLowerCase() };
        },
        route: (state) => (state.category === 'refund' ? 'refund' : 'other'),
      })
      .on('refund')
      .to('approve')
      .on('other')
      .to('write')
      .step('approve', {
        run: async (state, ctx) => {
          const approved = await ctx.interrupt({ question: 'Approve the refund?', message: state.message }, 'refund');
          return { reply: approved === true ? 'Your refund is on its way.' : 'We cannot refund this order.' };
        },
        route: () => 'ready',
      })
      .on('ready')
      .to('send')
      .step('write', {
        run: async (state, ctx) => {
          const response = await ctx.model.invoke([{ role: 'user', content: state.message }], { signal: ctx.signal });
          return { reply: response.text };
        },
      })
      .step('send', {
        run: async (state, ctx) => {
          await runTool(ctx, { id: 'send-1', name: 'send_mail', input: { to: state.email } }, () => ctx.sendMail(state.email, state.reply));
          ctx.emit('reply.sent', { to: state.email });
          return { sent: true };
        },
        route: () => 'done',
      })
      .on('done')
      .end(),
  );
}
// #region agent
/** The agent: the harness with its resources. The store is optional. */
export function createTriageAgent(model: LLM, sendMail: Ctx['sendMail'], store?: SessionStore) {
  return createAgent('triage', createTriageHarness(store), { model, sendMail });
}
// #endregion agent
