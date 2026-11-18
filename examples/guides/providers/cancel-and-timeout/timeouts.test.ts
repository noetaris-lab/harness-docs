// #region test
import { MockOllama } from '@noetaris/harness-ollama';
import type { LLMResponse } from '@noetaris/harness-types';
import { expect, test } from 'vitest';
import { createAnswerAgent } from './timeouts.ts';

const question = { messages: [{ role: 'user' as const, content: 'A long question' }] };
const answer: LLMResponse = { text: 'ok', toolCalls: [], stopReason: 'end', usage: { inputTokens: 10, outputTokens: 5 } };

test('the step hands a signal to the model call', async () => {
  const model = new MockOllama(answer);

  await createAnswerAgent(model, 1_000).run(question, {});

  // The mock keeps the options of its last call.
  expect(model.lastOptions.signal).toBeInstanceOf(AbortSignal);
});

test('a slow model is cut after the time limit', async () => {
  // The mock waits 200 ms before it answers, and stops waiting when its signal aborts.
  const model = new MockOllama(answer, { latencyMs: 200 });
  const started = Date.now();

  const outcome = await createAnswerAgent(model, 30).run(question, {});

  expect(outcome.signal).toBe('timeout');
  expect(Date.now() - started).toBeLessThan(150);
});
// #endregion test
