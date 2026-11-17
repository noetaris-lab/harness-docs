import { expect, test } from 'vitest';
import { pickModel } from '../src/pick-model.ts';

test('builds each adapter with its cache options', async () => {
  // The adapters throw in the constructor when an option is not valid, for example a cacheTtl
  // order that Anthropic rejects. Keys are fake: no request is made.
  const env = { ANTHROPIC_API_KEY: 'test', OPENAI_API_KEY: 'test', GEMINI_API_KEY: 'test' };
  const names: string[] = [];
  for (const [provider, model] of [
    ['anthropic', 'claude-test'],
    ['openai', 'gpt-test'],
    ['google', 'gemini-test'],
    ['ollama', 'qwen3:4b'],
  ]) {
    const saved = { ...process.env };
    Object.assign(process.env, env);
    try {
      names.push((await pickModel({ HARNESS_PROVIDER: provider, HARNESS_MODEL: model })).constructor.name);
    } finally {
      process.env = saved;
    }
  }

  expect(names).toEqual(['Claude', 'OpenAI', 'Gemini', 'Ollama']);
});
