// #region types
import type { Observer } from '@noetaris/harness';
import type { LLMUsageEvent } from '@noetaris/harness-types';

/** Token counts of one or more model calls. */
export interface Usage {
  calls: number;
  /** All input tokens, cached ones included. */
  input: number;
  output: number;
  /** Input tokens read from the provider's cache. `undefined`: the provider does not report it. */
  cacheRead: number | undefined;
  /** Input tokens written to the provider's cache. `undefined`: the provider does not report it. */
  cacheWrite: number | undefined;
}
// #endregion types

// #region meter
/**
 * An observer that adds up the token counts of every model call it sees.
 * `take()` returns the total since the last `take()`.
 */
export function createUsageMeter(): { observer: Observer; take(): Usage } {
  const empty = (): Usage => ({ calls: 0, input: 0, output: 0, cacheRead: undefined, cacheWrite: undefined });
  let total = empty();
  // Absent means unknown. Keep it unknown until a call reports a number.
  const add = (sum: number | undefined, value: number | undefined) =>
    value === undefined ? sum : (sum ?? 0) + value;

  return {
    observer: {
      // Every model adapter emits "llm.response" after a call, with the call's token counts.
      onEvent(_ctx, name, payload) {
        if (name !== 'llm.response') return;
        const { tokens } = payload as LLMUsageEvent;
        total.calls += 1;
        total.input += tokens.input;
        total.output += tokens.output;
        total.cacheRead = add(total.cacheRead, tokens.cacheRead);
        total.cacheWrite = add(total.cacheWrite, tokens.cacheWrite);
      },
    },
    take() {
      const result = total;
      total = empty();
      return result;
    },
  };
}
// #endregion meter

// #region describe
/** One line for the terminal, for example: `3 calls · input 4,210 (cached 3,900 = 93%) · output 180`. */
export function describeUsage(usage: Usage): string {
  const n = (value: number) => value.toLocaleString('en-US');
  const cached =
    usage.cacheRead === undefined
      ? 'cache not reported'
      : `cached ${n(usage.cacheRead)} = ${usage.input === 0 ? 0 : Math.round((usage.cacheRead / usage.input) * 100)}%`;
  const written = usage.cacheWrite ? `, written to cache ${n(usage.cacheWrite)}` : '';
  const calls = `${usage.calls} ${usage.calls === 1 ? 'call' : 'calls'}`;
  return `${calls} · input ${n(usage.input)} (${cached}${written}) · output ${n(usage.output)}`;
}
// #endregion describe

// #region cost
/**
 * What the input of these calls costs, compared with the same calls without a cache.
 * `inputTokens` is the total; the cached parts are inside it.
 *
 * The factors are Anthropic's for a 5-minute cache: a read costs 0.1 of the input price,
 * a write 1.25. Other providers have other factors.
 */
export function inputCostFactor(usage: Usage, read = 0.1, write = 1.25): number {
  if (usage.input === 0) return 1;
  const cacheRead = usage.cacheRead ?? 0;
  const cacheWrite = usage.cacheWrite ?? 0;
  const uncached = usage.input - cacheRead - cacheWrite;
  return (uncached + cacheRead * read + cacheWrite * write) / usage.input;
}
// #endregion cost
