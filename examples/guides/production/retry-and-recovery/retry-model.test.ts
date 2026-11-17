import type { ObserverAware } from '@noetaris/harness';
import type { LLM } from '@noetaris/harness-types';
import { expect, test } from 'vitest';
import { say, scripted } from '../../../_shared/scripted.ts';
import { isRetryable, withRetry, withTimeout } from './retry-model.ts';

const question = [{ role: 'user' as const, content: 'hello' }];

/** A model that fails `failures` times with `error`, then answers. */
function failing(failures: number, error: unknown) {
  const calls = { count: 0 };
  const inner = scripted([say('hello')]);
  const model: LLM = {
    invoke: async (messages, options) => {
      calls.count += 1;
      if (calls.count <= failures) throw error;
      return inner.invoke(messages, options);
    },
  };
  return { model, calls };
}

test('a call that fails for a moment is tried again', async () => {
  const { model, calls } = failing(2, Object.assign(new Error('overloaded'), { status: 529 }));
  const retries: number[] = [];

  const response = await withRetry(model, { delayMs: 1, onRetry: ({ attempt }) => retries.push(attempt) }).invoke(question);

  expect(response.text).toBe('hello');
  expect(calls.count).toBe(3);
  expect(retries).toEqual([2, 3]);
});

test('a wrong request is not tried again, and the last attempt throws its error', async () => {
  const wrong = failing(5, Object.assign(new Error('bad key'), { status: 401 }));
  await expect(withRetry(wrong.model, { delayMs: 1 }).invoke(question)).rejects.toThrow('bad key');
  expect(wrong.calls.count).toBe(1);

  const down = failing(5, new Error('connection reset'));
  await expect(withRetry(down.model, { attempts: 2, delayMs: 1 }).invoke(question)).rejects.toThrow('connection reset');
  expect(down.calls.count).toBe(2);
});

test('a stopped run is not retried', async () => {
  const stop = new AbortController();
  stop.abort();

  expect(isRetryable(new Error('aborted'), stop.signal)).toBe(false);
  expect(isRetryable(Object.assign(new Error('slow down'), { status: 429 }))).toBe(true);
});

test('a call that hangs fails with a TimeoutError, and the retry gives each attempt its own limit', async () => {
  let calls = 0;
  const hanging: LLM = {
    invoke: (_messages, options) =>
      new Promise((_resolve, reject) => {
        calls += 1;
        options?.signal?.addEventListener('abort', () => reject(options.signal!.reason));
      }),
  };

  await expect(withRetry(withTimeout(hanging, 20), { attempts: 2, delayMs: 1 }).invoke(question)).rejects.toMatchObject({ name: 'TimeoutError' });
  expect(calls).toBe(2);
});

test('a wrapped model passes telemetry on to the model inside', async () => {
  const seen: unknown[] = [];
  const inner = scripted([say('hello')]);
  const aware: LLM & ObserverAware = {
    invoke: (messages, options) => inner.invoke(messages, options),
    withTelemetry: (telemetry) => {
      seen.push(telemetry);
      return aware;
    },
  };
  const telemetry = {} as Parameters<ObserverAware['withTelemetry']>[0];

  const scoped = (withRetry(withTimeout(aware, 1_000)) as LLM & ObserverAware).withTelemetry(telemetry) as LLM;

  expect((await scoped.invoke(question)).text).toBe('hello');
  expect(seen).toEqual([telemetry]);
});
