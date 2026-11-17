// #region header
import type { ObserverAware } from '@noetaris/harness';
import type { LLM } from '@noetaris/harness-types';

type Invoke = LLM['invoke'];
// #endregion header

// #region wrap
/**
 * Builds a model out of other models. `build` gets one `invoke` function for each model
 * and returns the new `invoke`.
 *
 * Adapters report their calls to observers through `withTelemetry`. The wrapper passes
 * that on, so a wrapped model is still visible in traces.
 */
function wrap(models: LLM[], build: (invokes: Invoke[]) => Invoke): LLM & ObserverAware {
  const plain = (model: LLM): Invoke => (messages, options) => model.invoke(messages, options);
  return {
    invoke: build(models.map(plain)),
    withTelemetry: (telemetry) => {
      const scoped = models.map((model) => {
        const aware = model as Partial<ObserverAware>;
        return typeof aware.withTelemetry === 'function' ? (aware.withTelemetry(telemetry) as LLM) : model;
      });
      return { invoke: build(scoped.map(plain)) };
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

// #region timeout
/** Gives each call at most `ms` milliseconds. A call that takes longer fails with a `TimeoutError`. */
export function withTimeout(model: LLM, ms: number): LLM {
  return wrap([model], ([invoke]) => (messages, options) => {
    const signals = [AbortSignal.timeout(ms)];
    if (options?.signal) signals.push(options.signal);
    return invoke!(messages, { ...options, signal: AbortSignal.any(signals) });
  });
}
// #endregion timeout

// #region retry-options
export interface RetryOptions {
  /** How many times to try in total. Default 3. */
  attempts?: number;
  /** The wait before the second try. It doubles for each later try. Default 500 ms. */
  delayMs?: number;
  /** Called before each new try. */
  onRetry?: (info: { attempt: number; error: unknown }) => void;
}
// #endregion retry-options

// #region retry
/** Tries a failed call again, with a growing wait in between. */
export function withRetry(model: LLM, { attempts = 3, delayMs = 500, onRetry }: RetryOptions = {}): LLM {
  return wrap([model], ([invoke]) => async (messages, options) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await invoke!(messages, options);
      } catch (error) {
        if (attempt >= attempts || !isRetryable(error, options?.signal)) throw error;
        onRetry?.({ attempt: attempt + 1, error });
        await wait(delayMs * 2 ** (attempt - 1), options?.signal);
      }
    }
  });
}
// #endregion retry

// #region fallback
/** Uses `backup` when `primary` fails. */
export function withFallback(primary: LLM, backup: LLM, onFallback?: (error: unknown) => void): LLM {
  return wrap([primary, backup], ([first, second]) => async (messages, options) => {
    try {
      return await first!(messages, options);
    } catch (error) {
      if (options?.signal?.aborted) throw error;
      onFallback?.(error);
      return second!(messages, options);
    }
  });
}
// #endregion fallback

// #region wait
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
// #endregion wait
