import { Ollama, OllamaApiError } from '@noetaris/harness-ollama';
import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { createModel, createTunedModel, explainErrors, main } from './setup.ts';

test('the adapter is created with each set of options', () => {
  expect(createModel('qwen3:4b')).toBeInstanceOf(Ollama);
  expect(createTunedModel('qwen3:4b')).toBeInstanceOf(Ollama);
});

test('the agent runs with the mock', async () => {
  const output = await captureOutput(main);
  expect(output).toBe('A harness is the code around a model that makes it an agent.\n');
  saveOutput(import.meta.url, 'mock', output);
});

test('the common errors are told apart', async () => {
  const failing = (error: unknown) => ({ invoke: async () => Promise.reject(error) });

  expect(await explainErrors(failing(new OllamaApiError(404, '{"error":"model not found"}')))).toBe(
    'The model is not installed. Run: ollama pull <model>',
  );
  expect(await explainErrors(failing(new OllamaApiError(400, '{"error":"does not support tools"}')))).toContain(
    'Ollama refused the request (400)',
  );
  // Nothing listens on this port: the request itself fails.
  expect(await explainErrors(new Ollama('qwen3:4b', { baseUrl: 'http://127.0.0.1:9' }))).toContain(
    'Cannot reach the Ollama server.',
  );
});

test('an image type that Ollama does not accept is refused before a request is sent', async () => {
  await expect(
    new Ollama('qwen3:4b').invoke([{ role: 'user', content: [{ type: 'image', data: 'AAAA', mediaType: 'image/gif' }] }]),
  ).rejects.toThrow('Unsupported image media type "image/gif" for Ollama. Supported: image/jpeg, image/png, image/webp, image/bmp.');
});
