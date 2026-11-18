import { MockOllama } from '@noetaris/harness-ollama';
import type { LLMResponse } from '@noetaris/harness-types';
import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { createAnswerAgent, runAndStop, runWithDeadline } from './timeouts.ts';

const answer: LLMResponse = { text: 'A long answer.', toolCalls: [], stopReason: 'end', usage: { inputTokens: 10, outputTokens: 5 } };

test('the ways a slow call can end', async () => {
  const output = await captureOutput(async () => {
    // #region cases
    // A mock model that takes 200 ms for each call.
    const slow = () => new MockOllama(answer, { latencyMs: 200 });
    const question = { messages: [{ role: 'user' as const, content: 'A long question' }] };

    const inTime = await createAnswerAgent(slow(), 1_000).run(question, {});
    console.log(`limit of 1000 ms on a 200 ms call: signal ${inTime.signal}`);

    const tooSlow = await createAnswerAgent(slow(), 50).run(question, {});
    console.log(`limit of 50 ms on a 200 ms call:   signal ${tooSlow.signal}`);

    const stopped = await runAndStop(slow(), 50);
    console.log(`stop() after 50 ms:                signal ${stopped.signal}`);

    const deadline = await runWithDeadline(slow(), 50);
    console.log(`a deadline of 50 ms for the turn:  signal ${deadline.signal}`);
    // #endregion cases
  });

  expect(output).toBe(
    [
      'limit of 1000 ms on a 200 ms call: signal done',
      'limit of 50 ms on a 200 ms call:   signal timeout',
      'stop() after 50 ms:                signal stopped',
      'a deadline of 50 ms for the turn:  signal stopped',
      '',
    ].join('\n'),
  );
  saveOutput(import.meta.url, 'timeouts', output);
});
