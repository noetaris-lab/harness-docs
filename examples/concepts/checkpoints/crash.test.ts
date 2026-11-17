import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { main } from './crash.ts';

test('with checkpoints a second process continues at the step that was running', async () => {
  const output = await captureOutput(main);
  const [off, step] = output.split("checkpoint: 'step'\n") as [string, string];

  // No checkpoints: nothing was saved, so the whole turn runs again and the card is charged twice.
  expect(off).toContain('after the crash: phase fresh');
  expect(off).toContain('checkpoints saved: none');
  expect(off).toContain('the card was charged 2x');
  // Checkpoints: the second process starts at `ship`.
  expect(step).toContain('after the crash: phase running, next step ship');
  expect(step).toContain('checkpoints saved: before charge, before ship');
  expect(step).toContain('steps done ["reserve","charge","ship"]');
  expect(step).toContain('the card was charged 1x');
  saveOutput(import.meta.url, 'crash', output);
});
