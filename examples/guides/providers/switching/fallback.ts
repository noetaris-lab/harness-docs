// #region fallback
import type { ObserverAware, TelemetryContext } from '@noetaris/harness';
import type { LLM } from '@noetaris/harness-types';

/**
 * A model that uses `primary`, and `backup` when `primary` fails.
 * `onFallback` is told why, so you can log it.
 */
export function withFallback(primary: LLM, backup: LLM, onFallback?: (error: unknown) => void): LLM & ObserverAware {
  const build = (first: LLM, second: LLM): LLM => ({
    invoke: async (messages, options) => {
      try {
        return await first.invoke(messages, options);
      } catch (error) {
        // The caller stopped the run. Do not start a second call.
        if (options?.signal?.aborted) throw error;
        onFallback?.(error);
        return second.invoke(messages, options);
      }
    },
  });

  // Adapters report their calls to observers through `withTelemetry`. Pass it on to both
  // models, so traces and token counts still work. `withTelemetry` returns `unknown`, because
  // the harness package knows no model types. The cast says what an adapter returns.
  const scoped = (model: LLM, telemetry: TelemetryContext): LLM => {
    const aware = model as Partial<ObserverAware>;
    return typeof aware.withTelemetry === 'function' ? (aware.withTelemetry(telemetry) as LLM) : model;
  };

  return {
    ...build(primary, backup),
    withTelemetry: (telemetry) => build(scoped(primary, telemetry), scoped(backup, telemetry)),
  };
}
// #endregion fallback
