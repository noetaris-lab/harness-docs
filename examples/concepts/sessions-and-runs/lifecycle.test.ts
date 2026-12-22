import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { branch, history, phases, running } from './lifecycle.ts';

test('a session moves through its phases, and its history can be branched', async () => {
  const first = await captureOutput(phases);

  const lines = first.trim().split('\n');
  expect(lines[0]).toContain('{"phase":"fresh"}');
  // The agent that runs the session answers without reading the store.
  expect(lines[1]).toContain('{"phase":"in-flight","step":null}');
  expect(lines[2]).toContain('{"phase":"completed","signal":"ordered"}');
  expect(lines[3]).toContain('"phase":"paused"');
  expect(lines[3]).toContain('"interruptId":"confirm"');
  expect(lines[4]).toContain('{"phase":"completed","signal":"ordered"}');
  saveOutput(import.meta.url, 'phases', first);

  const second = await captureOutput(history);
  const versions = second.trim().split('\n');
  expect(versions).toHaveLength(4);
  // Versions 1 and 2 are both paused. Only version 2 holds the answer that `resume` saved.
  expect(versions[1]).toContain('answers: {}');
  expect(versions[2]).toContain('answers: {"confirm":true}');
  saveOutput(import.meta.url, 'history', second);

  const third = await captureOutput(branch);
  expect(third).toContain('branch: signal ordered, items: tea, honey');
  expect(third).toContain('original: items: tea, cup, spoon');
  saveOutput(import.meta.url, 'branch', third);
});

test('with checkpoints, another instance sees a run in progress as running', async () => {
  const output = await captureOutput(running);

  expect(output).toContain('the worker itself:  {"phase":"in-flight","step":null}');
  expect(output).toContain('"phase":"running","step":"wait"');
  expect(output).toContain('"instanceId":"worker-1"');
  expect(output).toContain('at the end:         {"phase":"completed","signal":"done"}');
  saveOutput(import.meta.url, 'running', output);
});
