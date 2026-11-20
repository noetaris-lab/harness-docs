import { ask } from '../assistant.ts';
// #region create
import { MockOpenAI, OpenAI } from '@noetaris/harness-openai';
import type { LLM } from '@noetaris/harness-types';

/** The key comes from the environment variable OPENAI_API_KEY. */
export function createModel(model: string): LLM {
  return new OpenAI(model);
}
// #endregion create

// #region options
export function createTunedModel(model: string, tenantId: string): LLM {
  return new OpenAI(model, {
    // apiKey: '…',            // only when the key is not in OPENAI_API_KEY
    maxRetries: 0, // one request per invoke: your code owns the retries
    maxTokens: 2048, // reasoning tokens count toward it
    reasoningEffort: 'low', // how much a reasoning model thinks before it answers
    // Requests with the same key share a cache. One key for each tenant keeps them apart.
    promptCacheKey: tenantId,
    promptCacheRetention: '24h', // the longest time OpenAI may keep the cache
    cacheTtl: '12h', // the shortest time a cache write lives, on gpt-5.6 and later
  });
}
// #endregion options

// #region mock
/** In tests, the mock takes the model's place. It needs no key and no network. */
export async function main(): Promise<void> {
  const model = new MockOpenAI({
    text: 'A harness is the code around a model that makes it an agent.',
    toolCalls: [],
    stopReason: 'end',
    usage: { inputTokens: 24, outputTokens: 14, cacheReadTokens: 0 },
  });
  await ask(model, 'What is a harness?');
}
// #endregion mock
