import { ask } from '../assistant.ts';
// #region create
import { Gemini, MockGemini } from '@noetaris/harness-google';
import type { LLM } from '@noetaris/harness-types';

/** The key comes from the environment variable GEMINI_API_KEY. */
export function createModel(model: string): LLM {
  return new Gemini(model);
}
// #endregion create

// #region options
export function createTunedModel(model: string): LLM {
  return new Gemini(model, {
    // apiKey: '…',            // only when the key is not in GEMINI_API_KEY
    temperature: 0.2,
    maxTokens: 2048,
    topK: 40,
    // For models that think before they answer: how hard to think, and a summary of it as `reasoning`.
    thinkingConfig: { thinkingLevel: 'low', includeThoughts: true },
  });
}
// #endregion options

// #region mock
/** In tests, the mock takes the model's place. It needs no key and no network. */
export async function main(): Promise<void> {
  const model = new MockGemini({
    text: 'A harness is the code around a model that makes it an agent.',
    toolCalls: [],
    stopReason: 'end',
    usage: { inputTokens: 24, outputTokens: 14, cacheReadTokens: 0 },
  });
  await ask(model, 'What is a harness?');
}
// #endregion mock
