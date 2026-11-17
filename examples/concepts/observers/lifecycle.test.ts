import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { callbacks, hooks, links } from './lifecycle.ts';

test('the hooks of a run fire in a fixed order', async () => {
  const output = await captureOutput(hooks);
  const names = output.trim().split('\n').map((line) => line.split(/\s{2,}/)[0]);

  expect(names[0]).toBe('onRunStart');
  expect(names.at(-1)).toBe('onRunEnd');
  expect(output).toContain('onStepSettled  count: ok, next: approve');
  expect(output).toContain('onStepSettled  approve: interrupt, next: pause');
  expect(output).toContain('onRunEnd       signal $interrupt');
  saveOutput(import.meta.url, 'hooks', output);
});

test('events and listeners see the same run in a lighter way', async () => {
  const output = await captureOutput(callbacks);

  expect(output).toContain('listeners.progress   {"message":"counting"}');
  expect(output).toContain('events.onAfterStep   count count=3');
  expect(output).toContain('events.onInterrupt   publish: Publish the count?');
  // The run paused, so it did not complete.
  expect(output).not.toContain('events.onComplete');
  saveOutput(import.meta.url, 'callbacks', output);
});

test('each run knows the run it continues', async () => {
  const output = await captureOutput(links);
  const lines = output.trim().split('\n');

  expect(lines[0]).toBe('run 1 on links: no earlier run');
  expect(lines[1]).toBe('run 2 on links: resumedFrom run 1, carrier {"note":"left by run 1"}');
  expect(lines[2]).toBe('run 3 on links: continuedFrom run 2');
  expect(lines[3]).toMatch(/^run 4 on the branch: /);
  saveOutput(import.meta.url, 'links', output);
});
