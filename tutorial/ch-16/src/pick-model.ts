import type { LLM } from '@noetaris/harness-types';

/**
 * Picks the model from the environment:
 *
 *   HARNESS_PROVIDER  anthropic | openai | google | ollama
 *   HARNESS_MODEL     the model name of that provider
 *
 * Only the chosen adapter is imported, so you install only the one you use.
 * Each adapter gets the options that make its prompt cache work well.
 */
export async function pickModel(env: NodeJS.ProcessEnv = process.env): Promise<LLM> {
  const provider = env.HARNESS_PROVIDER;
  const model = env.HARNESS_MODEL;
  if (!provider || !model) {
    throw new Error('Set HARNESS_PROVIDER and HARNESS_MODEL, for example: HARNESS_PROVIDER=ollama HARNESS_MODEL=qwen3:4b');
  }

  // #region cache-options
  switch (provider) {
    case 'anthropic': {
      const { Claude } = await import('@noetaris/harness-anthropic');
      // Marked blocks (the system prompt) are cached for an hour. `autoCache` also caches
      // the growing conversation, for five minutes.
      return new Claude(model, { autoCache: true, cacheTtl: { points: '1h', auto: '5m' } });
    }
    case 'openai': {
      const { OpenAI } = await import('@noetaris/harness-openai');
      // OpenAI caches by itself. The key sends requests of this agent to the same cache.
      return new OpenAI(model, { promptCacheKey: 'coding-agent' });
    }
    case 'google': {
      const { Gemini } = await import('@noetaris/harness-google');
      // Gemini caches by itself. There is nothing to set.
      return new Gemini(model);
    }
    case 'ollama': {
      const { Ollama } = await import('@noetaris/harness-ollama');
      // Ollama's cache lives as long as the model stays loaded.
      return new Ollama(model, { keepAlive: '30m' });
    }
    default:
      throw new Error(`Unknown HARNESS_PROVIDER "${provider}". Use anthropic, openai, google or ollama.`);
  }
  // #endregion cache-options
}
