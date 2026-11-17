// #region agent
import { createAgent, createHarness, field } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';

/** How many times the step really ran. */
export let executions = 0;
/** Makes the step fail this many times, to show what a retry does after an error. */
export let failures = 0;
export const failNext = (count: number) => void (failures = count);

const harness = createHarness()({
  messages: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
  needsApproval: field<boolean>({ default: () => false }),
})
  .store({ session: new InMemorySessionStore() })
  .loop((l) =>
    l
      .start()
      .step('reply', {
        run: async (state, ctx) => {
          executions += 1;
          if (failures > 0) {
            failures -= 1;
            throw new Error('the model is busy');
          }
          if (state.needsApproval) await ctx.interrupt('Send this reply?', 'approve');
          return { messages: [`reply to "${state.messages.at(-1)}"`], needsApproval: false };
        },
        route: () => 'replied',
      })
      .on('replied')
      .end(),
  );

export const agent = createAgent('support', harness, {});
// #endregion agent

// #region send
/** Runs one request and prints what came back and whether the step ran. */
async function send(label: string, input: Record<string, unknown>, resources: Record<string, unknown>) {
  const before = executions;
  const outcome = await agent.run(input, resources);
  const ran = executions - before;
  const messages = (outcome.state.messages as string[]).length;
  console.log(`${label.padEnd(44)} signal: ${String(outcome.signal).padEnd(10)} step ran: ${ran}x  messages: ${messages}`);
  return outcome;
}
// #endregion send

// #region turns
export async function turns(): Promise<void> {
  // Without a requestId, every call is a new turn.
  await send('hello (no requestId)', { messages: ['hello'] }, { sessionId: 'chat-1' });
  await send('hello again (no requestId)', { messages: ['hello'] }, { sessionId: 'chat-1' });

  // With a requestId, the same request runs once.
  await send('order status, request m-1', { messages: ['order status?'] }, { sessionId: 'chat-2', requestId: 'm-1' });
  await send('the same request m-1 again', { messages: ['order status?'] }, { sessionId: 'chat-2', requestId: 'm-1' });
  await send('a new request m-2', { messages: ['thanks'] }, { sessionId: 'chat-2', requestId: 'm-2' });
  // A late repeat of an earlier request is found in the history, and does not run.
  await send('a late repeat of m-1', { messages: ['order status?'] }, { sessionId: 'chat-2', requestId: 'm-1' });
}
// #endregion turns

// #region paused
export async function pausedRequests(): Promise<void> {
  // A request that pauses on a question: a repeat returns the same pause.
  await send('refund, request r-1', { messages: ['refund please'], needsApproval: true }, { sessionId: 'chat-3', requestId: 'r-1' });
  await send('the same request r-1 again', { messages: ['refund please'], needsApproval: true }, { sessionId: 'chat-3', requestId: 'r-1' });
  // A different request cannot jump the queue while the question is open.
  const blocked = await send('another request r-2 meanwhile', { messages: ['hello?'] }, { sessionId: 'chat-3', requestId: 'r-2' });
  console.log(`  -> ${(blocked.state.$error as Error).name}`);
  // After the answer, a repeat of r-1 returns the finished outcome.
  await agent.resume(true, 'chat-3', 'approve');
  await send('r-1 again, after the answer', { messages: ['refund please'], needsApproval: true }, { sessionId: 'chat-3', requestId: 'r-1' });

  // A request that fails: a repeat continues it, and does not add its message twice.
  failNext(1);
  await send('question, request q-1 (fails)', { messages: ['a question'] }, { sessionId: 'chat-4', requestId: 'q-1' });
  await send('the same request q-1 again', { messages: ['a question'] }, { sessionId: 'chat-4', requestId: 'q-1' });
}
// #endregion paused
