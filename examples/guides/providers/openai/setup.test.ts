import { OpenAI } from '@noetaris/harness-openai';
import type { TextBlock } from '@noetaris/harness-types';
import { afterEach, expect, test, vi } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { createModel, createTunedModel, main } from './setup.ts';

// A fake key: these tests never reach the network. The adapter checks its input first.
process.env.OPENAI_API_KEY ??= 'test-key';

test('the adapter is created with each set of options', () => {
  expect(createModel('gpt-test')).toBeInstanceOf(OpenAI);
  expect(createTunedModel('gpt-test', 'tenant-1')).toBeInstanceOf(OpenAI);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('the tuned model asks for its cache options on each request', async () => {
  // Catch the HTTP request the SDK sends, and answer it with a short reply.
  let body: Record<string, unknown> = {};
  vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => {
    body = JSON.parse(String(init.body));
    const reply = {
      id: 'resp_1',
      object: 'response',
      status: 'completed',
      output: [{ type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'ok', annotations: [] }] }],
      usage: { input_tokens: 5, output_tokens: 1, total_tokens: 6, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
    };
    return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } });
  });

  await createTunedModel('gpt-5.6', 'tenant-1').invoke([{ role: 'user', content: 'hi' }]);

  expect(body).toMatchObject({
    prompt_cache_key: 'tenant-1',
    prompt_cache_retention: '24h',
    prompt_cache_options: { ttl: '12h' },
  });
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
