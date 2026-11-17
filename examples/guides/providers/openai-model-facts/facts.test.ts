import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { contextUse, describeModels, shouldCompact } from './facts.ts';

test('known models have a context window, unknown ones do not', async () => {
  const output = await captureOutput(() => describeModels(['gpt-4o', 'gpt-5.5', 'gpt-5.6-terra', 'ft:gpt-4o:acme:x', 'my-deployment']));
  const lines = output.trim().split('\n');

  expect(lines[0]).toMatch(/gpt-4o +context window: 128000 +cache breakpoints: no/);
  expect(lines[1]).toMatch(/gpt-5\.5 +context window: 1050000 +cache breakpoints: no/);
  expect(lines[2]).toMatch(/cache breakpoints: yes/);
  // A fine-tune has no entry in the table, but its base model is known to be older.
  expect(lines[3]).toMatch(/ft:gpt-4o:acme:x +context window: unknown +cache breakpoints: no/);
  // An unknown id: no window, and cache breakpoints are not taken away.
  expect(lines[4]).toMatch(/my-deployment +context window: unknown +cache breakpoints: yes/);
  saveOutput(import.meta.url, 'facts', output);
});

test('the context use of a call comes from its usage', () => {
  expect(contextUse({ inputTokens: 64_000, outputTokens: 10, contextWindowSize: 128_000 })).toBe(0.5);
  expect(contextUse({ inputTokens: 64_000, outputTokens: 10 })).toBeUndefined();
  expect(shouldCompact({ inputTokens: 110_000, outputTokens: 10, contextWindowSize: 128_000 })).toBe(true);
  expect(shouldCompact({ inputTokens: 64_000, outputTokens: 10, contextWindowSize: 128_000 })).toBe(false);
  // Unknown size: do not guess.
  expect(shouldCompact({ inputTokens: 900_000, outputTokens: 10 })).toBe(false);
});
