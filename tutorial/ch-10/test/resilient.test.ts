import { MockOllama } from '@noetaris/harness-ollama';
import type { LLM } from '@noetaris/harness-types';
import { expect, test } from 'vitest';
import { chat } from '../src/chat.ts';
import { isRetryable, withFallback, withRetry, withTimeout } from '../src/resilient.ts';
import type { Toolbox } from '../src/tools.ts';
import { copyOfProject, saveTranscript, say, scriptedTerminal, useTools } from './support.ts';

/** A model that fails `failures` times with `error`, then answers. */
function failing(failures: number, error: unknown, answer = 'ok') {
  const model = {
    calls: 0,
    invoke: (async () => {
      model.calls += 1;
      if (model.calls <= failures) throw error;
      return say(answer);
    }) as LLM['invoke'],
  };
  return model;
}

const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

test('withRetry tries again until the call works', async () => {
  const model = failing(2, new Error('connection reset'));
  const retries: number[] = [];

  const response = await withRetry(model, { delayMs: 1, onRetry: ({ attempt }) => retries.push(attempt) }).invoke([]);

  expect(response.text).toBe('ok');
  expect(model.calls).toBe(3);
  expect(retries).toEqual([2, 3]);
});

test('withRetry gives up after the last attempt and throws the last error', async () => {
  const model = failing(10, new Error('connection reset'));

  await expect(withRetry(model, { attempts: 3, delayMs: 1 }).invoke([])).rejects.toThrow('connection reset');
  expect(model.calls).toBe(3);
});

test('withRetry does not repeat a request that is wrong', async () => {
  const model = failing(10, httpError(401));

  await expect(withRetry(model, { delayMs: 1 }).invoke([])).rejects.toThrow('HTTP 401');
  expect(model.calls).toBe(1);
});

test('isRetryable: server errors, timeouts and rate limits are worth a retry', () => {
  expect(isRetryable(httpError(500))).toBe(true);
  expect(isRetryable(httpError(429))).toBe(true);
  expect(isRetryable(httpError(408))).toBe(true);
  expect(isRetryable(new Error('socket hang up'))).toBe(true);
  expect(isRetryable(httpError(400))).toBe(false);
  expect(isRetryable(httpError(404))).toBe(false);
  // Nothing is retried once the caller stopped the run.
  expect(isRetryable(new Error('socket hang up'), AbortSignal.abort())).toBe(false);
});

test('withRetry stops waiting at once when the run is stopped', async () => {
  const model = failing(10, new Error('connection reset'));
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 20);

  const started = Date.now();
  await expect(
    withRetry(model, { delayMs: 5_000 }).invoke([], { signal: controller.signal }),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(Date.now() - started).toBeLessThan(1_000);
  expect(model.calls).toBe(1);
});

test('withTimeout cuts a call that takes too long with a TimeoutError', async () => {
  const slow = new MockOllama(say('late'), { latencyMs: 500 });

  await expect(withTimeout(slow, 30).invoke([])).rejects.toMatchObject({ name: 'TimeoutError' });
  // A call that is fast enough is not touched, and the caller's signal still works.
  expect((await withTimeout(new MockOllama(say('fast')), 500).invoke([])).text).toBe('fast');
  await expect(
    withTimeout(slow, 5_000).invoke([], { signal: AbortSignal.abort() }),
  ).rejects.toMatchObject({ name: 'AbortError' });
});

test('a timeout is retried, each try with a fresh time limit', async () => {
  let calls = 0;
  const slowOnce: LLM = {
    invoke: (messages, options) => {
      calls += 1;
      return new MockOllama(say('answer'), { latencyMs: calls === 1 ? 500 : 0 }).invoke(messages, options);
    },
  };

  const response = await withRetry(withTimeout(slowOnce, 40), { delayMs: 1 }).invoke([]);

  expect(response.text).toBe('answer');
  expect(calls).toBe(2);
});

test('withFallback uses the backup when the primary fails', async () => {
  const primary = failing(10, new Error('primary is down'));
  const backup = failing(0, null, 'from the backup');
  const reasons: string[] = [];

  const model = withFallback(primary, backup, (error) => reasons.push((error as Error).message));

  expect((await model.invoke([])).text).toBe('from the backup');
  expect(reasons).toEqual(['primary is down']);
  // A stop is not a reason to ask the backup.
  await expect(model.invoke([], { signal: AbortSignal.abort() })).rejects.toThrow();
  expect(backup.calls).toBe(1);
});

test('a wrapped model still reports its calls to observers', async () => {
  const events: string[] = [];
  const model = withFallback(
    withRetry(withTimeout(new MockOllama(say('hello')), 1_000)),
    new MockOllama(say('backup')),
  );
  const { createCodingAgent } = await import('../src/agent.ts');
  const { createSessionStore } = await import('../src/sessions.ts');
  const root = copyOfProject();
  const agent = createCodingAgent(root, createSessionStore(root));

  await agent.run(
    { messages: [{ role: 'user', content: 'hi' }] },
    { model, sessionId: 's', observer: { onEvent: (_ctx: unknown, name: string) => events.push(name) } },
  );

  expect(events).toEqual(['llm.request', 'llm.response']);
});

test('the chat survives a model that fails twice, then answers', async () => {
  const notes: string[] = [];
  const flaky = failing(2, httpError(503), 'The project is a small shopping cart.');
  const model = withRetry(flaky, {
    delayMs: 1,
    onRetry: ({ attempt, error }) => notes.push(`[model] try ${attempt} after: ${(error as Error).message}`),
  });
  const terminal = scriptedTerminal(['What is this project?']);
  const note = terminal.note;
  // Print the retry notes where the person would see them.
  const flush = () => notes.splice(0).forEach((line) => note(line));
  terminal.print = ((print) => (text: string) => (flush(), print(text)))(terminal.print);

  await chat(terminal, model, copyOfProject(), 'session-1');

  expect(flaky.calls).toBe(3);
  expect(terminal.transcript).toContain('[model] try 2 after: HTTP 503');
  expect(terminal.transcript).toContain('The project is a small shopping cart.');
  saveTranscript('retry', terminal.transcript);
});

test('when every try fails, the turn ends as failed and the session stays usable', async () => {
  const down = failing(3, httpError(503), 'Back again. The project is a small shopping cart.');
  const notes: string[] = [];
  const model = withRetry(down, {
    attempts: 3,
    delayMs: 1,
    onRetry: ({ attempt, error }) => notes.push(`[model] try ${attempt} after: ${(error as Error).message}`),
  });
  const terminal = scriptedTerminal(['What is this project?', 'Are you there now?']);
  const note = terminal.note;
  // Print the retry notes where the person would see them.
  const flush = () => notes.splice(0).forEach((line) => note(line));
  terminal.print = ((print) => (text: string) => (flush(), print(text)))(terminal.print);

  await chat(terminal, model, copyOfProject(), 'session-1');

  expect(terminal.transcript).toContain('[model] try 3 after: HTTP 503');
  expect(terminal.transcript).toContain('The turn failed: HTTP 503');
  expect(terminal.transcript).toContain('Back again.');
  saveTranscript('failed', terminal.transcript);
});

test('a bug in a step also ends the turn as failed, with the error message', async () => {
  const terminal = scriptedTerminal(['hello', 'still there?']);
  // A model that returns something no adapter would: the step cannot read it.
  const broken = { invoke: async () => ({ text: 'x' }) } as unknown as LLM;

  await chat(terminal, broken, copyOfProject(), 'session-1');

  expect(terminal.transcript.match(/The turn failed: /g)).toHaveLength(2);
});

test('a step that fails after the model asked for tools leaves no tool call open', async () => {
  // A connected toolbox with a bug: it throws when `action` asks whether a call needs permission.
  const broken: Toolbox = {
    definitions: [{ name: 'deploy', description: 'Deploys the project.', inputSchema: { type: 'object' } }],
    needsPermission: () => {
      throw new Error('the deploy toolbox is broken');
    },
    changesFile: () => false,
    run: async () => 'deployed',
  };
  const model = new MockOllama([
    useTools({ name: 'list_files', input: { path: '.' } }, { name: 'deploy', input: {} }),
    say('The deploy tool does not work.'),
  ]);
  const terminal = scriptedTerminal(['Deploy the project.', 'What went wrong?']);

  await chat(terminal, model, copyOfProject(), 'session-1', [broken]);

  expect(terminal.transcript).toContain('The turn failed: the deploy toolbox is broken');
  // The next model call gets a result for both calls of the failed turn.
  expect(model.lastMessages.map((message) => message.role)).toEqual(['user', 'assistant', 'tool', 'tool', 'user']);
  expect(model.lastMessages[2]).toMatchObject({ role: 'tool', content: 'Not run: the turn failed.' });
  expect(model.lastMessages[3]).toMatchObject({ role: 'tool', content: 'Not run: the turn failed.' });
  expect(terminal.transcript).toContain('The deploy tool does not work.');
});
