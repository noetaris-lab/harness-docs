// #region wrap
import type { ObserverAware } from '@noetaris/harness';
import type { LLM } from '@noetaris/harness-types';

type Invoke = LLM['invoke'];

/**
 * Builds a model around another model. `build` gets the inner model's `invoke` and returns
 * the new one.
 *
 * Adapters report their calls to observers through `withTelemetry`. The wrapper passes that
 * on, so a wrapped model is still visible to tracing and to token counting.
 */
function wrapModel(model: LLM, build: (invoke: Invoke) => Invoke): LLM & ObserverAware {
  const plain = (inner: LLM): Invoke => (messages, options) => inner.invoke(messages, options);
  return {
    invoke: build(plain(model)),
    withTelemetry: (telemetry) => {
      const aware = model as Partial<ObserverAware>;
      const scoped = typeof aware.withTelemetry === 'function' ? (aware.withTelemetry(telemetry) as LLM) : model;
      return { invoke: build(plain(scoped)) };
    },
  };
}
// #endregion wrap

// #region retryable
/** Whether trying the same call again can help. */
export function isRetryable(error: unknown, callerSignal?: AbortSignal): boolean {
  // The caller stopped the run. Do not work against that.
  if (callerSignal?.aborted) return false;
  const status = (error as { status?: unknown })?.status;
  if (typeof status === 'number') {
    // The request itself is wrong (bad key, unknown model, invalid input): the same answer again.
    // 408 (timeout) and 429 (too many requests) are worth another try.
    if (status >= 400 && status < 500 && status !== 408 && status !== 429) return false;
  }
  return true;
}
// #endregion retryable

// #region retry
export interface ModelRetryOptions {
  /** How many times to try in total. Default 3. */
  attempts?: number;
  /** The wait before the second try, in milliseconds. It doubles for each later try. Default 500. */
  delayMs?: number;
  /** Called before each new try. */
  onRetry?: (info: { attempt: number; error: unknown }) => void;
}

/** Tries a failed call again, with a growing wait in between. */
export function withRetry(model: LLM, { attempts = 3, delayMs = 500, onRetry }: ModelRetryOptions = {}): LLM {
  return wrapModel(model, (invoke) => async (messages, options) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await invoke(messages, options);
      } catch (error) {
        if (attempt >= attempts || !isRetryable(error, options?.signal)) throw error;
        onRetry?.({ attempt: attempt + 1, error });
        await wait(delayMs * 2 ** (attempt - 1), options?.signal);
      }
    }
  });
}

/** Waits `ms` milliseconds. Ends at once, with the signal's reason, when the signal aborts. */
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
// #endregion retry

// #region timeout
/** Gives each call at most `ms` milliseconds. A call that takes longer fails with a `TimeoutError`. */
export function withTimeout(model: LLM, ms: number): LLM {
  return wrapModel(model, (invoke) => (messages, options) => {
    const signals = [AbortSignal.timeout(ms)];
    if (options?.signal) signals.push(options.signal);
    return invoke(messages, { ...options, signal: AbortSignal.any(signals) });
  });
}
// #endregion timeout
