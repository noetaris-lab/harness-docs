// #region system-with-imports
import type { LLM, LLMResponse, Message, TextBlock } from '@noetaris/harness-types';

// #region system
const RULES = 'You are the support assistant of a bike shop. Answer in two sentences. (… many more rules …)';

/**
 * The system prompt as two blocks. The first never changes, so it ends with a cache point.
 * The second is different for each customer, so it comes after the mark.
 */
export function systemFor(customer: string): TextBlock[] {
  return [
    { type: 'text', text: RULES, cachePoint: true },
    { type: 'text', text: `The customer is ${customer}.` },
  ];
}
// #endregion system
// #endregion system-with-imports

// #region ask
export async function ask(model: LLM, customer: string, question: string): Promise<LLMResponse> {
  const messages: Message[] = [{ role: 'user', content: question }];
  return model.invoke(messages, { system: systemFor(customer) });
}
// #endregion ask

// #region cost
/** The tokens of one call, split by price. The three parts add up to `inputTokens`. */
export function splitInput(usage: LLMResponse['usage']) {
  // An absent count is unknown, not zero. It is counted as plain here, so the cost is an upper limit.
  const read = usage.cacheReadTokens ?? 0;
  const written = usage.cacheWriteTokens ?? 0;
  return { read, written, plain: usage.inputTokens - read - written };
}

/**
 * What the input costs, as a multiple of the same input without a cache.
 * `readFactor` and `writeFactor` are the provider's prices for cached tokens,
 * relative to the normal input price.
 */
export function inputCostFactor(usage: LLMResponse['usage'], readFactor: number, writeFactor: number): number {
  const { read, written, plain } = splitInput(usage);
  return (plain + read * readFactor + written * writeFactor) / usage.inputTokens;
}
// #endregion cost

// #region report
/** Prints the split and the cost of each call, with Anthropic's factors for a 5-minute cache. */
export function report(calls: Array<{ label: string; usage: LLMResponse['usage'] }>): void {
  for (const { label, usage } of calls) {
    const { read, written, plain } = splitInput(usage);
    const known = usage.cacheReadTokens !== undefined;
    const factor = inputCostFactor(usage, 0.1, 1.25).toFixed(2);
    console.log(
      `${label.padEnd(22)} input ${String(usage.inputTokens).padStart(5)} = ${plain} plain + ${read} read + ${written} written` +
        (known ? `  -> ${factor} x the price` : '  (cache counts not reported)'),
    );
  }
}
// #endregion report
