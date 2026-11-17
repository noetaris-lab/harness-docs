// #region pick-model
import type { LLM } from '@noetaris/harness-types';

/**
 * Picks the model from the environment:
 *
 *   HARNESS_PROVIDER  anthropic | openai | google | ollama
 *   HARNESS_MODEL     the model name of that provider
 *
 * Only the chosen adapter is imported, so you install only the one you use.
 */
export async function pickModel(env: NodeJS.ProcessEnv = process.env): Promise<LLM> {
  const provider = env.HARNESS_PROVIDER;
  const model = env.HARNESS_MODEL;
  if (!provider || !model) {
    throw new Error('Set HARNESS_PROVIDER and HARNESS_MODEL, for example: HARNESS_PROVIDER=ollama HARNESS_MODEL=qwen3:4b');
  }

  switch (provider) {
    case 'anthropic': {
      const { Claude } = await import('@noetaris/harness-anthropic');
      return new Claude(model);
    }
    case 'openai': {
      const { OpenAI } = await import('@noetaris/harness-openai');
      return new OpenAI(model);
    }
    case 'google': {
      const { Gemini } = await import('@noetaris/harness-google');
      return new Gemini(model);
    }
    case 'ollama': {
      const { Ollama } = await import('@noetaris/harness-ollama');
      return new Ollama(model);
    }
    default:
      throw new Error(`Unknown HARNESS_PROVIDER "${provider}". Use anthropic, openai, google or ollama.`);
  }
}
// #endregion pick-model
