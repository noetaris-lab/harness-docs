import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { history, phases, running } from './lifecycle.ts';

test('a session moves through its phases, and its history can be branched', async () => {
  const first = await captureOutput(phases);

  const lines = first.trim().split('\n');
  expect(lines[0]).toContain('{"phase":"fresh"}');
  // status() reads the store: a run that is still working has saved nothing yet.
  expect(lines[1]).toContain('{"phase":"fresh"}');
  expect(lines[2]).toContain('{"phase":"completed","signal":"ordered"}');
  expect(lines[3]).toContain('"phase":"paused"');
  expect(lines[3]).toContain('"interruptId":"confirm"');
  expect(lines[4]).toContain('{"phase":"completed","signal":"ordered"}');
  saveOutput(import.meta.url, 'phases', first);

  const second = await captureOutput(history);
  expect(second).toContain('branch: signal ordered, items: tea, honey');
  expect(second).toContain('original: items: tea, cup, spoon');
  saveOutput(import.meta.url, 'history', second);
});

test('with checkpoints, a run in progress has the phase running', async () => {
  const output = await captureOutput(running);

  expect(output).toContain('"phase":"running","step":"wait"');
  expect(output).toContain('"instanceId":"worker-1"');
  expect(output).toContain('at the end:    {"phase":"completed","signal":"done"}');
  saveOutput(import.meta.url, 'running', output);
});
