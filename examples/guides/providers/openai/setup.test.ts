import { OpenAI } from '@noetaris/harness-openai';
import type { TextBlock } from '@noetaris/harness-types';
import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { createModel, createTunedModel, main } from './setup.ts';

// A fake key: these tests never reach the network. The adapter checks its input first.
process.env.OPENAI_API_KEY ??= 'test-key';

test('the adapter is created with each set of options', () => {
  expect(createModel('gpt-test')).toBeInstanceOf(OpenAI);
  expect(createTunedModel('gpt-test', 'tenant-1')).toBeInstanceOf(OpenAI);
});

test('the agent runs with the mock', async () => {
  const output = await captureOutput(main);
  expect(output).toBe('A harness is the code around a model that makes it an agent.\n');
  saveOutput(import.meta.url, 'mock', output);
});

test('more than three cache points are refused on a model that takes them', async () => {
  const blocks: TextBlock[] = Array.from({ length: 4 }, (_, i) => ({ type: 'text', text: `part ${i}`, cachePoint: true }));
  let message = '';
  try {
    await new OpenAI('gpt-5.6').invoke([{ role: 'user', content: 'hi' }], { system: blocks });
  } catch (error) {
    message = (error as Error).message;
  }
  expect(message).toMatch(/cache points/i);
  saveOutput(import.meta.url, 'too-many-cache-points', message);
});

test('an image type that OpenAI does not accept is refused before a request is sent', async () => {
  await expect(
    new OpenAI('gpt-test').invoke([{ role: 'user', content: [{ type: 'image', data: 'AAAA', mediaType: 'image/bmp' }] }]),
  ).rejects.toThrow('Unsupported image media type "image/bmp" for OpenAI. Supported: image/jpeg, image/png, image/gif, image/webp.');
});
