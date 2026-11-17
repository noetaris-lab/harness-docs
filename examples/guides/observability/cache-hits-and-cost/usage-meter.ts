// #region types
import type { Observer } from '@noetaris/harness';

/** Prices in your currency for one million tokens. Take them from your provider's price list. */
export interface Prices {
  input: number;
  output: number;
  /** Tokens read from the cache. Usually much cheaper than `input`. */
  cacheRead: number;
  /** Tokens written to the cache. With some providers dearer than `input`. */
  cacheWrite: number;
}

export interface Usage {
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** True when at least one call did not report cache counts. The cache numbers are then too low. */
  cacheUnknown: boolean;
}

/** The token counts on an "llm.response" event. */
interface ResponseEvent {
  modelId: string;
  tokens: { input: number; output: number; cacheRead?: number; cacheWrite?: number };
}
// #endregion types

// #region meter
/** Adds up the tokens of every model call it sees, for each model. */
export function createUsageMeter() {
  const byModel = new Map<string, Usage>();

  const observer: Observer = {
    onEvent: (_ctx, type, payload) => {
      if (type !== 'llm.response') return;
      const { modelId, tokens } = payload as ResponseEvent;

      const usage = byModel.get(modelId) ?? { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheUnknown: false };
      usage.calls += 1;
      usage.input += tokens.input;
      usage.output += tokens.output;
      // A missing count means "not reported", which is not the same as 0.
      if (tokens.cacheRead === undefined) usage.cacheUnknown = true;
      usage.cacheRead += tokens.cacheRead ?? 0;
      usage.cacheWrite += tokens.cacheWrite ?? 0;
      byModel.set(modelId, usage);
    },
  };

  return { observer, usage: () => new Map(byModel) };
}
// #endregion meter

// #region hit-rate
/** The share of input tokens that came from the cache, from 0 to 1. */
export function cacheHitRate(usage: Usage): number {
  return usage.input === 0 ? 0 : usage.cacheRead / usage.input;
}
// #endregion hit-rate

// #region cost
/** What the calls cost, and what they would have cost without the cache. */
export function cost(usage: Usage, prices: Prices) {
  // The cached tokens are parts of the input count: take them out before pricing the rest.
  const plainInput = usage.input - usage.cacheRead - usage.cacheWrite;
  const perToken = (price: number) => price / 1_000_000;

  const actual =
    plainInput * perToken(prices.input) +
    usage.cacheRead * perToken(prices.cacheRead) +
    usage.cacheWrite * perToken(prices.cacheWrite) +
    usage.output * perToken(prices.output);
  const withoutCache = usage.input * perToken(prices.input) + usage.output * perToken(prices.output);

  return { actual, withoutCache, saved: withoutCache - actual };
}
// #endregion cost
