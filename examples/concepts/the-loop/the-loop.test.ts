import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { main as reviewLoop } from './review-loop.ts';
import { buildBrokenLoop, reportBrokenLoop, runUnknownSignal } from './validation.ts';

test('the loop follows signals until one of them ends the run', async () => {
  const output = await captureOutput(reviewLoop);

  expect(output.trim().split('\n').at(-1)).toBe('ended with "fits": "a loop is a graph of"');
  // draft, then check and shorten in turns, and a last check.
  expect(output.match(/^check/gm)).toHaveLength(4);
  expect(output.match(/^shorten/gm)).toHaveLength(3);
  saveOutput(import.meta.url, 'review-loop', output);
});

test('a broken loop is rejected when it is defined, with every problem listed', () => {
  expect(buildBrokenLoop).toThrow(/loop validation failed/);
  try {
    buildBrokenLoop();
  } catch (error) {
    expect((error as { violations: string[] }).violations.length).toBeGreaterThanOrEqual(2);
  }
});

test('the validation error lists every problem in its message', async () => {
  const output = await captureOutput(reportBrokenLoop);

  expect(output).toContain('loop validation failed:');
  expect(output.trim().split('\n')).toHaveLength(5);
  saveOutput(import.meta.url, 'validation', output);
});

test('an unhandled signal rejects the run', async () => {
  const output = await captureOutput(runUnknownSignal);

  expect(output).toBe('UnknownSignalError: step "count" emitted signal "finished" with no matching .on() transition\n');
  saveOutput(import.meta.url, 'unknown-signal', output);
});
