import { MockClaude } from '@noetaris/harness-anthropic';
import { MockOllama } from '@noetaris/harness-ollama';
import type { LLM } from '@noetaris/harness-types';
import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { say } from '../../../_shared/scripted.ts';
import { ask, createAssistant } from '../assistant.ts';
import { withFallback } from './fallback.ts';
import { createWriterAgent } from './two-models.ts';

const down = { invoke: async () => Promise.reject(new Error('503 overloaded')) };

test('the same agent runs on models of two providers', async () => {
  const output = await captureOutput(async () => {
    await ask(new MockClaude(say('Answer from the Anthropic mock.')), 'hello');
    await ask(new MockOllama(say('Answer from the Ollama mock.')), 'hello');
  });
  expect(output).toBe('Answer from the Anthropic mock.\nAnswer from the Ollama mock.\n');
});

test('the backup answers when the primary fails', async () => {
  const output = await captureOutput(async () => {
    // #region use-fallback
    // A primary that always fails, and a mock from `@noetaris/harness-ollama` as the backup.
    const primary: LLM = { invoke: async () => Promise.reject(new Error('503 overloaded')) };
    const backup = new MockOllama({
      text: 'Answer from the backup model.',
      toolCalls: [],
      stopReason: 'end',
      usage: { inputTokens: 10, outputTokens: 5 },
    });

    const model = withFallback(primary, backup, (error) => console.log(`primary failed: ${(error as Error).message}`));
    await ask(model, 'hello');
    // #endregion use-fallback
  });
  expect(output).toBe('primary failed: 503 overloaded\nAnswer from the backup model.\n');
  saveOutput(import.meta.url, 'fallback', output);
});

test('the backup is not asked when the primary works, or when the run was stopped', async () => {
  const backup = new MockOllama(say('backup'));
  const working = withFallback(new MockClaude(say('primary')), backup);
  expect((await working.invoke([])).text).toBe('primary');
  expect(backup.lastMessages).toEqual([]);

  await expect(withFallback(down, backup).invoke([{ role: 'user', content: 'x' }], { signal: AbortSignal.abort() })).rejects.toThrow();
  expect(backup.lastMessages).toEqual([]);
});

test('a model behind withFallback still reports its calls to observers', async () => {
  const events: string[] = [];
  const model = withFallback(down, new MockOllama(say('ok')));

  await createAssistant(model).run(
    { messages: [{ role: 'user', content: 'hi' }] },
    { observer: { onEvent: (_ctx: unknown, name: string) => events.push(name) } },
  );

  expect(events).toEqual(['llm.request', 'llm.response']);
});

test('each step uses the model it was given', async () => {
  const planner = new MockClaude(say('1. tides 2. animals'));
  const writer = new MockOllama(say('Tide pools are small worlds.'));

  const outcome = await createWriterAgent({ planner, writer }).run({ topic: 'tide pools' }, {});

  expect(outcome.state.text).toBe('Tide pools are small worlds.');
  expect(planner.lastMessages[0]).toEqual({ role: 'user', content: 'Outline a text about tide pools.' });
  expect(writer.lastMessages[0]).toEqual({ role: 'user', content: 'Write the text for this outline:\n1. tides 2. animals' });
});
