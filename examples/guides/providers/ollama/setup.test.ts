import { createServer } from 'node:net';
import { Ollama, OllamaApiError } from '@noetaris/harness-ollama';
import { afterEach, expect, test, vi } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { createModel, createTunedModel, explainErrors, main } from './setup.ts';

test('the adapter is created with each set of options', () => {
  expect(createModel('qwen3:4b')).toBeInstanceOf(Ollama);
  expect(createTunedModel('qwen3:4b')).toBeInstanceOf(Ollama);
});

/** A port on this machine that nothing listens on: a server takes a free one and closes again. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  await new Promise((resolve) => server.close(resolve));
  return port;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test('the tuned model sends its options to the server', async () => {
  const fetch = vi.fn(async () =>
    Response.json({
      message: { role: 'assistant', content: 'Hello.' },
      done: true,
      done_reason: 'stop',
      prompt_eval_count: 5,
      eval_count: 2,
    }),
  );
  vi.stubGlobal('fetch', fetch);

  const response = await createTunedModel('qwen3:4b').invoke([{ role: 'user', content: 'Hi.' }]);

  expect(response.text).toBe('Hello.');
  const body = JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body));
  expect(body).toMatchObject({ model: 'qwen3:4b', keep_alive: '30m', options: { num_ctx: 8192 } });
  // No `think` is sent: the server's default for the model applies.
  expect(body).not.toHaveProperty('think');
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
  expect(await explainErrors(failing(new OllamaApiError(400, '{"error":"does not support tools"}')))).toBe(
    'Ollama refused the request: Ollama API error: HTTP 400 — {"error":"does not support tools"}',
  );
  expect(await explainErrors(new Ollama('qwen3:4b', { baseUrl: `http://127.0.0.1:${await closedPort()}` }))).toBe(
    'Cannot reach the Ollama server. Is it running?',
  );
});

test('an error that is not a refused connection is passed on', async () => {
  const failing = (error: unknown) => ({ invoke: async () => Promise.reject(error) });

  // What Node's `fetch` throws when no response header arrives in time.
  const tooSlow = new TypeError('fetch failed', { cause: Object.assign(new Error('Headers Timeout Error'), { code: 'UND_ERR_HEADERS_TIMEOUT' }) });
  await expect(explainErrors(failing(tooSlow))).rejects.toBe(tooSlow);

  const stopped = new DOMException('This operation was aborted', 'AbortError');
  await expect(explainErrors(failing(stopped))).rejects.toBe(stopped);
});

test('an image type that Ollama does not accept is refused before a request is sent', async () => {
  await expect(
    new Ollama('qwen3:4b').invoke([{ role: 'user', content: [{ type: 'image', data: 'AAAA', mediaType: 'image/gif' }] }]),
  ).rejects.toThrow('Unsupported image media type "image/gif" for Ollama. Supported: image/jpeg, image/png, image/webp, image/bmp.');
});
