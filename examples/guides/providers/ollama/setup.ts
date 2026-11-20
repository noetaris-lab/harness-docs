import { ask } from '../assistant.ts';
// #region create
import { MockOllama, Ollama, OllamaApiError } from '@noetaris/harness-ollama';
import type { LLM } from '@noetaris/harness-types';

/** No key. The adapter talks to the Ollama server on this machine. */
export function createModel(model: string): LLM {
  return new Ollama(model);
}
// #endregion create

// #region options
export function createTunedModel(model: string): LLM {
  return new Ollama(model, {
    baseUrl: 'http://localhost:11434', // the default; change it for a server on another machine
    temperature: 0.2,
    maxTokens: 2048,
    numCtx: 8192, // the context window: sent to the server, and reported in `usage.contextWindowSize`
    keepAlive: '30m', // keep the model loaded, and with it the prompt cache
    think: false, // no thinking: the answer gets the whole maxTokens budget
  });
}
// #endregion options

// #region errors
/** Runs a call and explains the two errors you meet most often with Ollama. */
export async function explainErrors(model: LLM): Promise<string> {
  try {
    const response = await model.invoke([{ role: 'user', content: 'hello' }]);
    return response.text;
  } catch (error) {
    if (error instanceof OllamaApiError && error.status === 404) return 'The model is not installed. Run: ollama pull <model>';
    if (error instanceof OllamaApiError) return `Ollama refused the request (${error.status}): ${error.message}`;
    return `Cannot reach the Ollama server. Is it running? (${(error as Error).message})`;
  }
}
// #endregion errors

// #region mock
/** In tests, the mock takes the model's place. It needs no server. */
export async function main(): Promise<void> {
  const model = new MockOllama({
    text: 'A harness is the code around a model that makes it an agent.',
    toolCalls: [],
    stopReason: 'end',
    usage: { inputTokens: 24, outputTokens: 14 },
  });
  await ask(model, 'What is a harness?');
}
// #endregion mock
