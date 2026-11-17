// #region lookup
import { acceptsCacheBreakpoints, getContextWindow } from '@noetaris/harness-openai-models';
import type { LLMResponse } from '@noetaris/harness-types';

/** Prints what the package knows about each model id. */
export function describeModels(modelIds: string[]): void {
  for (const id of modelIds) {
    const window = getContextWindow(id);
    console.log(
      `${id.padEnd(18)} context window: ${String(window ?? 'unknown').padEnd(8)} cache breakpoints: ${acceptsCacheBreakpoints(id) ? 'yes' : 'no'}`,
    );
  }
}
// #endregion lookup

// #region budget
/**
 * How full the context window was in one call, from 0 to 1.
 * `undefined` when the adapter could not tell the size of the window.
 */
export function contextUse(usage: LLMResponse['usage']): number | undefined {
  if (usage.contextWindowSize === undefined) return undefined;
  // inputTokens is the whole input, cached tokens included.
  return usage.inputTokens / usage.contextWindowSize;
}

/** Whether it is time to shorten the conversation before the next call. */
export function shouldCompact(usage: LLMResponse['usage'], threshold = 0.8): boolean {
  const use = contextUse(usage);
  return use !== undefined && use >= threshold;
}
// #endregion budget
