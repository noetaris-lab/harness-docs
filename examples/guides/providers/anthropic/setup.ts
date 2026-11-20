import { ask } from '../assistant.ts';
// #region create
import { Claude, MockClaude } from '@noetaris/harness-anthropic';
import type { LLM } from '@noetaris/harness-types';

/** The key comes from the environment variable ANTHROPIC_API_KEY. */
export function createModel(model: string): LLM {
  return new Claude(model);
}
// #endregion create

// #region options
export function createTunedModel(model: string): LLM {
  return new Claude(model, {
    // apiKey: '…',            // only when the key is not in ANTHROPIC_API_KEY
    maxRetries: 0, // one request per invoke: your code owns the retries
    temperature: 0.2,
    maxTokens: 2048, // the default is 16384
    // Cache every request up to its last block, and keep marked blocks for an hour.
    autoCache: true,
    cacheTtl: { points: '1h', auto: '5m' },
  });
}
// #endregion options

// #region thinking
export function createThinkingModel(model: string): LLM {
  return new Claude(model, {
    // The model decides when and how much to think. Its thinking text comes back as `reasoning`.
    thinking: { type: 'adaptive', display: 'summarized' },
    effort: 'high',
  });
}
// #endregion thinking

// #region mock
/** In tests, the mock takes the model's place. It needs no key and no network. */
export async function main(): Promise<void> {
  const model = new MockClaude({
    text: 'A harness is the code around a model that makes it an agent.',
    toolCalls: [],
    stopReason: 'end',
    usage: { inputTokens: 24, outputTokens: 14, cacheReadTokens: 0, cacheWriteTokens: 0 },
  });
  await ask(model, 'What is a harness?');
}
// #endregion mock
