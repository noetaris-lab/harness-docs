import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { InMemorySessionStore } from '@noetaris/harness-store';
import { afterEach, expect, test } from 'vitest';
import { saveOutput } from '../../../_shared/capture.ts';
import { say, scripted } from '../../../_shared/scripted.ts';
import { createHttpServer, serve } from './server.ts';

let server: (Server & { stopRuns(): void }) | undefined;
afterEach(() => new Promise<void>((done) => (server ? (server.closeAllConnections(), server.close(() => done())) : done())));

async function start(model = scripted([say('We open at nine.')])) {
  server = createHttpServer(model, new InMemorySessionStore());
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as any };
  };
  return { base, call, model };
}

test('a message is one turn, and the session remembers earlier turns', async () => {
  const { call, model } = await start();
  const log: string[] = [];
  const show = (line: string, result: { status: number; body: unknown }) => log.push(`${line}\n  -> ${result.status} ${JSON.stringify(result.body)}`);

  show('POST /sessions/s1/messages {"text":"When do you open?"}', await call('POST', '/sessions/s1/messages', { text: 'When do you open?' }));
  show('GET  /sessions/s1', await call('GET', '/sessions/s1'));
  await call('POST', '/sessions/s1/messages', { text: 'And on Sunday?' });

  expect(model.lastMessages.map((message) => message.role)).toEqual(['user', 'assistant', 'user']);
  expect(log[0]).toContain('-> 200 {"status":"answered","answer":"We open at nine."}');
  expect(log[1]).toContain('-> 200 {"phase":"completed","signal":"answered"}');
  saveOutput(import.meta.url, 'turn', log.join('\n'));
});

test('a turn that needs approval answers 202, and continues with the answer', async () => {
  const { call } = await start(scripted([say('Your refund is on its way.')]));
  const log: string[] = [];
  const show = (line: string, result: { status: number; body: unknown }) => log.push(`${line}\n  -> ${result.status} ${JSON.stringify(result.body)}`);

  const waiting = await call('POST', '/sessions/s2/messages', { text: 'I want a refund.' });
  show('POST /sessions/s2/messages {"text":"I want a refund."}', waiting);
  const blocked = await call('POST', '/sessions/s2/messages', { text: 'Hello?' });
  show('POST /sessions/s2/messages {"text":"Hello?"}', blocked);
  const answered = await call('POST', '/sessions/s2/answers', { interruptId: 'refund', answer: true });
  show('POST /sessions/s2/answers {"interruptId":"refund","answer":true}', answered);
  const again = await call('POST', '/sessions/s2/answers', { interruptId: 'refund', answer: true });

  expect(waiting.status).toBe(202);
  expect(waiting.body.questions).toEqual([{ interruptId: 'refund', prompt: { question: 'Approve this refund?', message: 'I want a refund.' } }]);
  expect(blocked).toEqual({ status: 409, body: { status: 'waiting' } });
  expect(answered).toEqual({ status: 200, body: { status: 'answered', answer: 'Your refund is on its way.' } });
  expect(again.status).toBe(409);
  saveOutput(import.meta.url, 'approval', log.join('\n'));
});

test('a repeated request with the same idempotency key runs once', async () => {
  let calls = 0;
  const mock = scripted([say('We open at nine.')]);
  const model = { invoke: ((messages, options) => ((calls += 1), mock.invoke(messages, options))) as typeof mock.invoke };
  const { call } = await start(model as never);

  const first = await call('POST', '/sessions/s3/messages', { text: 'When do you open?' }, { 'idempotency-key': 'msg-1' });
  const second = await call('POST', '/sessions/s3/messages', { text: 'When do you open?' }, { 'idempotency-key': 'msg-1' });

  expect(second).toEqual(first);
  expect(calls).toBe(1);
});

test('a failing model gives 502, and the same request can be sent again', async () => {
  let fail = true;
  const mock = scripted([say('We open at nine.')]);
  const model = { invoke: (async (messages, options) => (fail ? Promise.reject(new Error('model overloaded')) : mock.invoke(messages, options))) as typeof mock.invoke };
  const { call } = await start(model as never);

  const failed = await call('POST', '/sessions/s4/messages', { text: 'When do you open?' }, { 'idempotency-key': 'msg-1' });
  fail = false;
  const retried = await call('POST', '/sessions/s4/messages', { text: 'When do you open?' }, { 'idempotency-key': 'msg-1' });

  expect(failed).toEqual({ status: 502, body: { status: 'failed', error: 'model overloaded' } });
  expect(retried.body).toEqual({ status: 'answered', answer: 'We open at nine.' });
  // The message was added once, not twice.
  expect(mock.lastMessages).toHaveLength(1);
});

test('a body that is not JSON gets 400, and no turn runs', async () => {
  const { base, call } = await start();

  const post = (path: string) => fetch(`${base}${path}`, { method: 'POST', body: '{bad' });
  const message = await post('/sessions/s10/messages');
  const stream = await post('/sessions/s10/stream');

  expect(message.status).toBe(400);
  expect(await message.json()).toEqual({ error: 'the body is not valid JSON' });
  expect(stream.status).toBe(400);
  expect((await call('GET', '/sessions/s10')).body).toEqual({ phase: 'fresh' });
});

test('progress is sent as server-sent events, then the result', async () => {
  const { base } = await start();

  const response = await fetch(`${base}/sessions/s5/stream`, { method: 'POST', body: JSON.stringify({ text: 'When do you open?' }) });
  const text = await response.text();

  expect(response.headers.get('content-type')).toBe('text/event-stream');
  expect(text).toBe(
    'event: progress\ndata: {"message":"asking the model"}\n\nevent: result\ndata: {"status":"answered","answer":"We open at nine."}\n\n',
  );
  saveOutput(import.meta.url, 'stream', text);
});

test('stopRuns stops a turn in progress, and the next request continues it', async () => {
  const { call } = await start(scripted([say('We open at nine.')], { latencyMs: 300 }));

  const slow = call('POST', '/sessions/s6/messages', { text: 'When do you open?' }, { 'idempotency-key': 'msg-1' });
  await new Promise((done) => setTimeout(done, 50));
  server!.stopRuns();

  // The model call was cut by the stop, and the session is saved.
  expect(await slow).toEqual({ status: 503, body: { status: 'stopped' } });
  expect((await call('GET', '/sessions/s6')).body.phase).toBe('paused');
  const retried = await call('POST', '/sessions/s6/messages', { text: 'When do you open?' }, { 'idempotency-key': 'msg-1' });
  expect(retried.body).toEqual({ status: 'answered', answer: 'We open at nine.' });
});

test('a second request for a session that this process already runs gets 409 busy', async () => {
  const { base, call } = await start(scripted([say('We open at nine.')], { latencyMs: 200 }));

  const first = call('POST', '/sessions/s7/messages', { text: 'When do you open?' });
  await new Promise((done) => setTimeout(done, 50));
  const second = await call('POST', '/sessions/s7/messages', { text: 'Hello?' });
  const stream = await fetch(`${base}/sessions/s7/stream`, { method: 'POST', body: JSON.stringify({ text: 'Hello?' }) });

  expect(second).toEqual({ status: 409, body: { status: 'busy' } });
  // The stream endpoint answers with a status code too: no event stream was started.
  expect(stream.status).toBe(409);
  expect(await stream.json()).toEqual({ status: 'busy' });
  expect((await first).status).toBe(200);
});

test('a repeated stream request with the same idempotency key runs once', async () => {
  const { base, model } = await start();
  const post = () =>
    fetch(`${base}/sessions/s8/stream`, { method: 'POST', headers: { 'idempotency-key': 'msg-1' }, body: JSON.stringify({ text: 'When do you open?' }) }).then((response) => response.text());

  await post();
  const repeat = await post();

  expect(repeat).toBe('event: result\ndata: {"status":"answered","answer":"We open at nine."}\n\n');
  expect(model.lastMessages).toHaveLength(1);
});

test('serve listens on a port, and stops the runs on SIGTERM', async () => {
  const before = process.listeners('SIGTERM');
  server = serve(scripted([say('We open at nine.')], { latencyMs: 300 }), new InMemorySessionStore(), 0);
  await new Promise<void>((done) => server!.once('listening', done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const onSigterm = process.listeners('SIGTERM').find((listener) => !before.includes(listener))!;
  process.removeListener('SIGTERM', onSigterm);

  const slow = fetch(`${base}/sessions/s9/messages`, { method: 'POST', body: JSON.stringify({ text: 'When do you open?' }) });
  await new Promise((done) => setTimeout(done, 50));
  // What the process does when it gets the signal.
  (onSigterm as () => void)();

  expect((await slow).status).toBe(503);
  expect(server.listening).toBe(false);
});
