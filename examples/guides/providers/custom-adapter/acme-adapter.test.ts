// #region server
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { MockObserver } from '@noetaris/harness-testing';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createAssistant } from '../assistant.ts';
import { AcmeChat } from './acme-adapter.ts';

// A stand-in for the Acme API: it answers after a short wait, and remembers the last request.
let server: Server;
let baseUrl = '';
let lastRequest: any;
let mode: 'ok' | 'tools' | 'error' = 'ok';

beforeAll(async () => {
  server = createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    lastRequest = JSON.parse(text);
    await new Promise((done) => setTimeout(done, 80));
    if (mode === 'error') return void response.writeHead(503).end();
    const body =
      mode === 'tools'
        ? { reply: '', calls: [{ call_id: 'c-1', tool: 'search', args: { q: 'tides' } }], finish: 'tools', tokens: { prompt: 20, completion: 4 } }
        : { reply: 'Hello from Acme.', finish: 'stop', tokens: { prompt: 12, completion: 5 } };
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((done) => (server.closeAllConnections(), server.close(done))));
// #endregion server

// #region contract-tests
test('translates the request and the response', async () => {
  mode = 'tools';
  const model = new AcmeChat('acme-large', { baseUrl });

  const response = await model.invoke(
    [
      { role: 'user', content: 'Search for tides.' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'c-0', name: 'search', input: { q: 'x' } }] },
      { role: 'tool', toolCallId: 'c-0', content: 'nothing' },
    ],
    { system: [{ type: 'text', text: 'Be brief.' }], tools: [{ name: 'search', description: 'Search.', inputSchema: { type: 'object' } }] },
  );

  expect(lastRequest.messages.map((message: { role: string }) => message.role)).toEqual(['system', 'user', 'assistant', 'tool']);
  expect(lastRequest.tools).toEqual([{ name: 'search', about: 'Search.', schema: { type: 'object' } }]);
  expect(response).toEqual({
    text: '',
    toolCalls: [{ id: 'c-1', name: 'search', input: { q: 'tides' } }],
    stopReason: 'tool_use',
    providerStopReason: 'tools',
    usage: { inputTokens: 20, outputTokens: 4 },
  });
});

test('an abort rejects with the reason of the signal', async () => {
  mode = 'ok';
  const model = new AcmeChat('acme-large', { baseUrl });

  // Already aborted: nothing is sent.
  await expect(model.invoke([], { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
  // Aborted during the call, by a time limit: the reason is a TimeoutError.
  await expect(model.invoke([{ role: 'user', content: 'hi' }], { signal: AbortSignal.timeout(20) })).rejects.toMatchObject({
    name: 'TimeoutError',
  });
});

test('refuses what the provider cannot take before a request is sent', async () => {
  const model = new AcmeChat('acme-large', { baseUrl });
  lastRequest = undefined;

  await expect(
    model.invoke([{ role: 'user', content: [{ type: 'image', data: 'AAAA', mediaType: 'image/png' }] }]),
  ).rejects.toThrow('Acme does not accept images.');
  expect(lastRequest).toBeUndefined();
});

test('in an agent, each call reports a request and then a response or an error', async () => {
  const model = new AcmeChat('acme-large', { baseUrl });
  const observer = new MockObserver();
  const run = (input: string) => createAssistant(model).run({ messages: [{ role: 'user', content: input }] }, { observer });

  mode = 'ok';
  expect((await run('hi')).signal).toBe('done');
  mode = 'error';
  expect((await run('hi')).signal).toBe('$error');

  expect(observer.calls.onEvent.map((call) => call.name)).toEqual(['llm.request', 'llm.response', 'llm.request', 'llm.error']);
  const [request, response] = observer.calls.onEvent.map((call) => call.payload as { callId: string; tokens?: unknown });
  expect(response!.callId).toBe(request!.callId);
  expect(response!.tokens).toEqual({ input: 12, output: 5 });
});
// #endregion contract-tests
