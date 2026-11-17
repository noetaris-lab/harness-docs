import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { say, scripted } from '../../../_shared/scripted.ts';
import { createAnswerAgent, runAndStop, runWithDeadline } from './timeouts.ts';

const slow = () => scripted([say('A long answer.')], { latencyMs: 200 });
const question = { messages: [{ role: 'user', content: 'A long question' }] };

test('the three ways a slow call can end', async () => {
  const output = await captureOutput(async () => {
    const inTime = await createAnswerAgent(slow(), 1_000).run(question, {});
    console.log(`limit of 1000 ms on a 200 ms call: signal ${inTime.signal}`);

    const tooSlow = await createAnswerAgent(slow(), 50).run(question, {});
    console.log(`limit of 50 ms on a 200 ms call:   signal ${tooSlow.signal}`);

    const stopped = await runAndStop(slow(), 50);
    console.log(`stop() after 50 ms:                signal ${stopped.signal}`);

    const deadline = await runWithDeadline(slow(), 50);
    console.log(`a deadline of 50 ms for the turn:  signal ${deadline.signal}`);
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

// #region test
test('the step hands a signal to the model call', async () => {
  const model = scripted([say('ok')]);

  await createAnswerAgent(model, 1_000).run(question, {});

  // The mock keeps the options of its last call.
  expect(model.lastOptions.signal).toBeInstanceOf(AbortSignal);
});

test('a slow model is cut after the time limit', async () => {
  // The mock waits 200 ms before it answers, and stops waiting when its signal aborts.
  const model = scripted([say('late')], { latencyMs: 200 });
  const started = Date.now();

  const outcome = await createAnswerAgent(model, 30).run(question, {});

  expect(outcome.signal).toBe('timeout');
  expect(Date.now() - started).toBeLessThan(150);
});
// #endregion test
