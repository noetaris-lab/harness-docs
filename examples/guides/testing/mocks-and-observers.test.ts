// #region header
import { MockOllama } from '@noetaris/harness-ollama';
import { MockObserver } from '@noetaris/harness-testing';
import type { LLM, LLMResponse } from '@noetaris/harness-types';
import { expect, test } from 'vitest';
import { createTriageAgent } from './triage.ts';

const noMail = async () => {};
const input = { email: 'an@example.com', message: 'When do you open?' };
// #endregion header

// #region response
/** A complete model response with the given text. */
const text = (value: string): LLMResponse => ({
  text: value,
  toolCalls: [],
  stopReason: 'end',
  usage: { inputTokens: 10, outputTokens: 5 },
});
// #endregion response

// #region mock-model
test('a mock model answers from a script, one response for each call', async () => {
  const model = new MockOllama([text('question'), text('We open at nine.')]);
  const agent = createTriageAgent(model, noMail);

  const outcome = await agent.run(input, {});

  expect(outcome.state.category).toBe('question');
  expect(outcome.state.reply).toBe('We open at nine.');
  // The mock remembers its last call.
  expect(model.lastMessages).toEqual([{ role: 'user', content: 'When do you open?' }]);
  expect(model.lastOptions.signal).toBeInstanceOf(AbortSignal);
});
// #endregion mock-model

// #region failing-model
/** A model that fails a number of times, then answers. Any object with `invoke` is a model. */
function flaky(failures: number, then: LLM): LLM {
  let left = failures;
  return {
    invoke: async (messages, options) => {
      if (left-- > 0) throw new Error('model overloaded');
      return then.invoke(messages, options);
    },
  };
}

test('a model that fails ends the run with the error', async () => {
  const agent = createTriageAgent(flaky(1, new MockOllama([text('question')])), noMail);

  const outcome = await agent.run(input, {});

  expect(outcome.signal).toBe('$error');
  expect(outcome.state.$error?.message).toBe('model overloaded');
});
// #endregion failing-model

// #region slow-model
test('a slow mock model lets you test a stop', async () => {
  const model = new MockOllama([text('question')], { latencyMs: 5_000 });
  const handle = createTriageAgent(model, noMail).run(input, {});

  setTimeout(() => handle.stop(), 20);
  const outcome = await handle;

  // The wait ended at once: the test does not take five seconds. A stop is not an error.
  expect(outcome.signal).toBeNull();
  expect(outcome.state.$error).toBeNull();
});
// #endregion slow-model

// #region observer-path
test('a mock observer shows the path a run took', async () => {
  const observer = new MockObserver();
  const agent = createTriageAgent(new MockOllama([text('question'), text('We open at nine.')]), noMail);

  await agent.run(input, { observer });

  expect(observer.settled().map((call) => call.ctx.stepName)).toEqual(['classify', 'write', 'send']);
  expect(observer.settled().map((call) => call.event.signal)).toEqual(['other', undefined, 'done']);
  expect(observer.calls.onRunEnd[0]?.event.signal).toBe('done');
});
// #endregion observer-path

// #region observer-events
test('a mock observer collects events by name', async () => {
  const observer = new MockObserver();
  const agent = createTriageAgent(new MockOllama([text('question'), text('We open at nine.')]), noMail);

  await agent.run(input, { observer });

  expect(observer.events('reply.sent')).toEqual([{ to: 'an@example.com' }]);
  // Two model calls, and what they cost.
  const responses = observer.events('llm.response') as Array<{ tokens: { input: number; output: number } }>;
  expect(responses).toHaveLength(2);
  expect(responses.reduce((sum, response) => sum + response.tokens.input, 0)).toBe(20);
  expect(observer.events('tool.call')).toMatchObject([{ toolName: 'send_mail' }]);
});
// #endregion observer-events

// #region observer-interrupt
test('a mock observer sees questions and failures', async () => {
  const observer = new MockObserver();
  const failingMail = async () => Promise.reject(new Error('mail server down'));

  // A refund: the run ends on the question of "approve", before any mail.
  const refund = createTriageAgent(new MockOllama([text('refund')]), failingMail);
  const paused = await refund.run({ ...input, message: 'Money back, please.' }, { observer });

  // No session store here, so the question cannot wait: the run ends on it.
  expect(observer.calls.onInterrupt.map((call) => call.event.interruptId)).toEqual(['refund']);
  expect(paused.signal).toBe('$interrupt');

  // The same observer serves a second run. Empty its lists first.
  observer.reset();
  expect(observer.calls.onStepStart).toEqual([]);

  // A question: the run gets to "send", and the mail fails there.
  const question = createTriageAgent(new MockOllama([text('question'), text('We open at nine.')]), failingMail);
  const failed = await question.run(input, { observer });

  expect(failed.signal).toBe('$error');
  expect(observer.calls.onStepError.map((call) => call.ctx.stepName)).toEqual(['send']);
  expect(observer.calls.onStepError[0]?.event.error).toMatchObject({ message: 'mail server down' });
});
// #endregion observer-interrupt
