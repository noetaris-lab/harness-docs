import { Gemini } from '@noetaris/harness-google';
import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { createModel, createTunedModel, main } from './setup.ts';

// A fake key: these tests never reach the network.
process.env.GEMINI_API_KEY ??= 'test-key';

test('the adapter is created with each set of options', () => {
  expect(createModel('gemini-test')).toBeInstanceOf(Gemini);
  expect(createTunedModel('gemini-test')).toBeInstanceOf(Gemini);
});

test('the agent runs with the mock', async () => {
  const output = await captureOutput(main);
  expect(output).toBe('A harness is the code around a model that makes it an agent.\n');
  saveOutput(import.meta.url, 'mock', output);
});
