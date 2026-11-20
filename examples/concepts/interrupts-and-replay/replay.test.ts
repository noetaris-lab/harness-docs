import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { allEffects, askInsideTry, main, twoQuestions } from './replay.ts';

test('a side effect before an interrupt happens again on resume, unless it is in an earlier step', async () => {
  const output = await captureOutput(main);
  const [unsafe, safe] = output.split('safe:\n').slice(1) as [string, string];

  expect(unsafe.match(/effect: mail/g)).toHaveLength(2);
  expect(safe.match(/effect: mail/g)).toHaveLength(1);
  expect(allEffects.filter((effect) => effect.startsWith('pay'))).toHaveLength(2);
  // A paused attempt has changed nothing.
  expect(unsafe).toContain('state while paused: status "new"');
  expect(safe).toContain('state while paused: status "waiting"');
  saveOutput(import.meta.url, 'replay', output);
});

test('a step with two interrupts runs three times, and keeps every answer', async () => {
  const output = await captureOutput(twoQuestions);

  expect(output).toBe(
    [
      'attempt 1 paused on "Which size?" -> answer "large"',
      'attempt 2 paused on "Which colour?" -> answer "green"',
      'attempt 3 finished: plan "large, green"',
      '',
    ].join('\n'),
  );
  saveOutput(import.meta.url, 'two-questions', output);
});

test('a catch around ctx.interrupt passes the pause on, and still gets the real errors', async () => {
  const output = await captureOutput(askInsideTry);

  expect(output).toBe(
    ['run:    signal $interrupt, status "new"', 'resume: signal done, status "failed: the payment service is down"', ''].join('\n'),
  );
  saveOutput(import.meta.url, 'catch', output);
});
