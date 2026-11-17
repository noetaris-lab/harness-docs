import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { say, scripted } from '../../_shared/scripted.ts';
import { ask, inputCostFactor, report, splitInput, systemFor } from './prefix.ts';

test('the stable block is first and marked, the changing block comes after it', async () => {
  const model = scripted([say('ok')]);

  await ask(model, 'Ana', 'When do you open?');
  const first = model.lastOptions.system;
  await ask(model, 'Binh', 'Do you repair e-bikes?');
  const second = model.lastOptions.system;

  expect(first).toEqual(systemFor('Ana'));
  // Same first block in both calls: a provider can reuse it.
  expect((first as { text: string }[])[0]).toEqual((second as { text: string }[])[0]);
  expect((first as { cachePoint?: boolean }[])[0]?.cachePoint).toBe(true);
  expect((first as { cachePoint?: boolean }[])[1]?.cachePoint).toBeUndefined();
});

test('the parts of the input add up, and the price follows them', async () => {
  const calls = [
    { label: 'no cache', usage: { inputTokens: 3000, outputTokens: 80, cacheReadTokens: 0, cacheWriteTokens: 0 } },
    { label: 'first call (writes)', usage: { inputTokens: 3000, outputTokens: 80, cacheReadTokens: 0, cacheWriteTokens: 2800 } },
    { label: 'next call (reads)', usage: { inputTokens: 3100, outputTokens: 60, cacheReadTokens: 2800, cacheWriteTokens: 0 } },
    { label: 'counts not reported', usage: { inputTokens: 3100, outputTokens: 60 } },
  ];

  expect(splitInput(calls[2]!.usage)).toEqual({ read: 2800, written: 0, plain: 300 });
  expect(inputCostFactor(calls[0]!.usage, 0.1, 1.25)).toBe(1);
  expect(inputCostFactor(calls[1]!.usage, 0.1, 1.25)).toBeCloseTo(1.233, 3);
  expect(inputCostFactor(calls[2]!.usage, 0.1, 1.25)).toBeCloseTo(0.187, 3);

  const output = await captureOutput(() => report(calls));
  expect(output.split('\n')[2]).toContain('-> 0.19 x the price');
  saveOutput(import.meta.url, 'cost', output);
});
