// #region setup
import { toErrorInfo } from '@noetaris/harness';
import { MockOllama } from '@noetaris/harness-ollama';
import { InMemorySessionStore } from '@noetaris/harness-store';
import type { LLMResponse } from '@noetaris/harness-types';
import { expect, test, vi } from 'vitest';
import { pickModel } from '../../_shared/pick-model.ts';
import { createTriageAgent } from './triage.ts';

/** A complete model response with the given text. */
const text = (value: string): LLMResponse => ({
  text: value,
  toolCalls: [],
  stopReason: 'end',
  usage: { inputTokens: 10, outputTokens: 5 },
});

/** The whole agent with a mock model, a real store, and a mail function that only records. */
function setup(responses: LLMResponse[]) {
  const mails: Array<{ to: string; text: string }> = [];
  const sendMail = vi.fn(async (to: string, text: string) => void mails.push({ to, text }));
  const store = new InMemorySessionStore();
  const agent = createTriageAgent(new MockOllama(responses), sendMail, store);
  return { agent, store, mails, sendMail };
}
// #endregion setup

// #region happy
test('a question is answered and mailed', async () => {
  const { agent, mails } = setup([text('question'), text('We open at nine.')]);

  const outcome = await agent.run({ email: 'an@example.com', message: 'When do you open?' }, { sessionId: 'ticket-1' });

  expect(outcome.signal).toBe('done');
  expect(outcome.state).toMatchObject({ category: 'question', reply: 'We open at nine.', sent: true });
  expect(mails).toEqual([{ to: 'an@example.com', text: 'We open at nine.' }]);
});
// #endregion happy

// #region pause
test('a refund waits for a person, and nothing is mailed until the answer', async () => {
  const { agent, mails } = setup([text('refund')]);

  const paused = await agent.run({ email: 'an@example.com', message: 'Money back, please.' }, { sessionId: 'ticket-2' });
  expect(paused.signal).toBe('$interrupt');
  expect(mails).toEqual([]);
  expect(await agent.status('ticket-2')).toMatchObject({ phase: 'paused', pendingInterrupts: [{ interruptId: 'refund' }] });

  const done = await agent.resume(false, 'ticket-2', 'refund');
  expect(done.signal).toBe('done');
  expect(mails).toEqual([{ to: 'an@example.com', text: 'We cannot refund this order.' }]);
});
// #endregion pause

// #region failure
test('a mail failure pauses the session, and a second try sends once', async () => {
  const { agent, sendMail, mails } = setup([text('question'), text('We open at nine.')]);
  const outage = new Error('mail server down');
  sendMail.mockRejectedValueOnce(outage);
  const input = { email: 'an@example.com', message: 'When do you open?' };

  const failed = await agent.run(input, { sessionId: 'ticket-3', requestId: 'r1' });
  expect(failed.signal).toBe('$error');
  // The plain copy of the error that the run saved.
  expect(failed.state.$error).toEqual(toErrorInfo(outage));

  const retried = await agent.run(input, { sessionId: 'ticket-3', requestId: 'r1' });
  expect(retried.signal).toBe('done');
  expect(mails).toHaveLength(1);
  // Two calls: the one that failed and the retry. The steps before were not run again.
  expect(sendMail).toHaveBeenCalledTimes(2);
});
// #endregion failure

// #region live
// A smoke test with a real model. It runs only when a provider is chosen:
//   HARNESS_PROVIDER=ollama HARNESS_MODEL=qwen3:4b pnpm test
test.skipIf(!process.env.HARNESS_PROVIDER)(
  'with a real model the agent classifies and replies',
  async () => {
    const mails: string[] = [];
    const agent = createTriageAgent(await pickModel(), async (_to, text) => void mails.push(text));

    const outcome = await agent.run({ email: 'an@example.com', message: 'What are your opening hours?' }, {});

    // A real model's words differ from run to run. Assert the shape, not the text.
    expect(outcome.signal).toBe('done');
    expect(outcome.state.category).toBe('question');
    expect(mails[0]?.length).toBeGreaterThan(0);
  },
  120_000,
);
// #endregion live
