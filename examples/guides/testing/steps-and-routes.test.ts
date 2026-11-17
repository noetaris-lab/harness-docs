// #region header
import { MockOllama } from '@noetaris/harness-ollama';
import { runRoute, runStep } from '@noetaris/harness-testing';
import type { LLMResponse } from '@noetaris/harness-types';
import { expect, test, vi } from 'vitest';
import { createTriageHarness } from './triage.ts';

// The harness without a store: a step test saves nothing.
const harness = createTriageHarness();
// A mail function that does nothing, for the steps that do not send.
const noMail = async () => {};

/** A complete model response with the given text. */
const text = (value: string): LLMResponse => ({
  text: value,
  toolCalls: [],
  stopReason: 'end',
  usage: { inputTokens: 10, outputTokens: 5 },
});
// #endregion header

// #region step
test('classify asks the model and stores a tidy category', async () => {
  const model = new MockOllama([text('  Refund\n')]);

  const result = await runStep(harness, 'classify', {
    slots: { model, sendMail: noMail },
    state: { message: 'I want my money back.' },
  });

  expect(result.state).toEqual({ category: 'refund' });
  // What did the step send to the model?
  expect(model.lastMessages[0]?.content).toContain('I want my money back.');
});
// #endregion step

// #region route
test('classify routes refunds to a person, and everything else to the writer', () => {
  expect(runRoute(harness, 'classify', { state: { category: 'refund' } })).toBe('refund');
  expect(runRoute(harness, 'classify', { state: { category: 'question' } })).toBe('other');
  expect(runRoute(harness, 'classify', { state: { category: 'something else' } })).toBe('other');
});
// #endregion route

// #region interrupt
test('approve asks a person, and writes the reply from the answer', async () => {
  const slots = { model: new MockOllama([]), sendMail: noMail };
  const state = { message: 'I want my money back.' };

  // Without an answer: the step pauses, and the result holds the question.
  const paused = await runStep(harness, 'approve', { slots, state });
  expect(paused.interrupted).toEqual({
    interruptId: 'refund',
    prompt: { question: 'Approve the refund?', message: 'I want my money back.' },
  });
  expect(paused.state).toBeNull();

  // With an answer: the step runs to its end.
  const yes = await runStep(harness, 'approve', { slots, state, interruptResponses: { refund: true } });
  expect(yes.state).toEqual({ reply: 'Your refund is on its way.' });
  const no = await runStep(harness, 'approve', { slots, state, interruptResponses: { refund: false } });
  expect(no.state).toEqual({ reply: 'We cannot refund this order.' });
});
// #endregion interrupt

// #region effects
test('send mails the reply, and reports it', async () => {
  const sendMail = vi.fn(async () => {});

  const result = await runStep(harness, 'send', {
    slots: { model: new MockOllama([]), sendMail },
    state: { email: 'an@example.com', reply: 'We open at nine.' },
  });

  expect(sendMail).toHaveBeenCalledWith('an@example.com', 'We open at nine.');
  expect(result.state).toEqual({ sent: true });
  expect(result.events.map((event) => event.name)).toEqual(['tool.call', 'tool.result', 'reply.sent']);
});
// #endregion effects

// #region error
test('a step that throws gives the error in the result', async () => {
  const sendMail = async () => Promise.reject(new Error('mail server down'));

  const result = await runStep(harness, 'send', {
    slots: { model: new MockOllama([]), sendMail },
    state: { email: 'an@example.com', reply: 'Hello.' },
  });

  expect(result.error?.message).toBe('mail server down');
  expect(result.state).toBeNull();
});
// #endregion error

// #region mistakes
test('a wrong step name is an error of the test, not a result', async () => {
  await expect(runStep(harness, 'clasify', { slots: { model: new MockOllama([]), sendMail: noMail }, state: {} })).rejects.toMatchObject({
    name: 'StepNotFoundError',
  });
  expect(() => runRoute(harness, 'write', { state: {} })).toThrow(expect.objectContaining({ name: 'NoRouteFunctionError' }));
});
// #endregion mistakes
