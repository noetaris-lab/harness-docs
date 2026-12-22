import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { aroundTheRun, handledByLoop, handledByRoute, unhandled } from './levels.ts';

test('an unhandled step error pauses the run, and the next run tries the step again', async () => {
  const output = await captureOutput(unhandled);
  expect(output).toContain('first run:  signal $error');
  expect(output).toContain('"phase":"paused"');
  expect(output).toContain('second run: signal done, result: ok after 2 tries');
  saveOutput(import.meta.url, 'unhandled', output);
});

test('a route that opted in decides what an error means', async () => {
  const output = await captureOutput(handledByRoute);
  // `tries` holds the failed attempts only: the step that failed could not count itself.
  expect(output).toContain('signal done, result: ok after 3 tries, failed tries: 2');
  saveOutput(import.meta.url, 'route', output);
});

test('an error step ends the run in the normal way', async () => {
  const output = await captureOutput(handledByLoop);
  expect(output).toContain('signal failed, problem: the service is down (try 1), $error: null');
  saveOutput(import.meta.url, 'on-error', output);
});

test('store and observer errors are reported and do not change the outcome', async () => {
  const output = await captureOutput(aroundTheRun);
  expect(output).toContain('signal done, result: ok');
  saveOutput(import.meta.url, 'around', output);
});
