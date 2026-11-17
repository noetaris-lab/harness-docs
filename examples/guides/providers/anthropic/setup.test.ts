import { Claude } from '@noetaris/harness-anthropic';
import type { TextBlock } from '@noetaris/harness-types';
import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { createModel, createThinkingModel, createTunedModel, main } from './setup.ts';

// A fake key: these tests never reach the network. The adapter checks its input first.
process.env.ANTHROPIC_API_KEY ??= 'test-key';

test('the adapter is created with each set of options', () => {
  expect(createModel('claude-test')).toBeInstanceOf(Claude);
  expect(createTunedModel('claude-test')).toBeInstanceOf(Claude);
  expect(createThinkingModel('claude-test')).toBeInstanceOf(Claude);
});

test('the agent runs with the mock', async () => {
  const output = await captureOutput(main);
  expect(output).toBe('A harness is the code around a model that makes it an agent.\n');
  saveOutput(import.meta.url, 'mock', output);
});

test('a cacheTtl order that Anthropic rejects is refused when the adapter is created', () => {
  expect(() => new Claude('claude-test', { autoCache: true, cacheTtl: { points: '5m', auto: '1h' } })).toThrow(
    "Invalid cacheTtl for Anthropic: auto is '1h' but points is '5m'.",
  );
});

test('more than four cache points are refused before a request is sent', async () => {
  const blocks: TextBlock[] = Array.from({ length: 5 }, (_, i) => ({ type: 'text', text: `part ${i}`, cachePoint: true }));
  await expect(new Claude('claude-test').invoke([{ role: 'user', content: 'hi' }], { system: blocks })).rejects.toThrow(
    'Too many cache points for Anthropic: 5. At most 4 are allowed per request',
  );
});

test('an image type that Anthropic does not accept is refused before a request is sent', async () => {
  await expect(
    new Claude('claude-test').invoke([
      { role: 'user', content: [{ type: 'image', data: 'AAAA', mediaType: 'image/bmp' }] },
    ]),
  ).rejects.toThrow('Unsupported image media type "image/bmp" for Anthropic. Supported: image/jpeg, image/png, image/gif, image/webp.');
});

test('with autoCache and two lifetimes, a cache point on the last block is refused', async () => {
  const model = new Claude('claude-test', { autoCache: true, cacheTtl: { points: '1h', auto: '5m' } });
  await expect(
    model.invoke([{ role: 'user', content: [{ type: 'text', text: 'hi', cachePoint: true }] }]),
  ).rejects.toThrow('Cache point on the last block conflicts with autoCache for Anthropic');
});
