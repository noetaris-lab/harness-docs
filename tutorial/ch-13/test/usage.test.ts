import { MockOllama } from '@noetaris/harness-ollama';
import type { LLMResponse } from '@noetaris/harness-types';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-node';
import { afterAll, expect, test } from 'vitest';
import { chat } from '../src/chat.ts';
import { startTracing } from '../src/tracing.ts';
import { createUsageMeter, describeUsage, inputCostFactor, type Usage } from '../src/usage.ts';
import { copyOfProject, saveTranscript, say, scriptedTerminal, useTools } from './support.ts';

/** A response with the token counts a provider would report. */
function costing(response: LLMResponse, usage: LLMResponse['usage']): LLMResponse {
  return { ...response, usage };
}

test('the system prompt is sent as a block with a cache point', async () => {
  const model = new MockOllama(say('Hello.'));

  await chat(scriptedTerminal(['hi']), model, copyOfProject(), 'session-1');

  expect(model.lastOptions.system).toEqual([
    { type: 'text', text: expect.stringMatching(/^You are a coding agent/), cachePoint: true },
  ]);
});

test('every call of a turn sends the same system prompt and the same tools', async () => {
  const seen: string[] = [];
  const mock = new MockOllama([useTools({ name: 'read_file', input: { path: 'README.md' } }), say('Done.')]);
  const model = {
    invoke: ((messages, options) => {
      seen.push(JSON.stringify([options?.system, options?.tools]));
      return mock.invoke(messages, options);
    }) as MockOllama['invoke'],
  };

  await chat(scriptedTerminal(['Read the README.']), model, copyOfProject(), 'session-1');

  // A cache only helps when the start of the request does not change between calls.
  expect(seen).toHaveLength(2);
  expect(seen[0]).toBe(seen[1]);
});

test('prints the token counts of a turn, with the cached part', async () => {
  // Call 1 writes the prefix to the cache. Call 2 and the next turn read it.
  const model = new MockOllama([
    costing(useTools({ name: 'read_file', input: { path: 'src/cart.ts' } }), {
      inputTokens: 2_100, outputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 2_000,
    }),
    costing(say('`total` ignores the quantity.'), {
      inputTokens: 2_350, outputTokens: 60, cacheReadTokens: 2_000, cacheWriteTokens: 250,
    }),
    costing(say('Multiply the price by `item.quantity`.'), {
      inputTokens: 2_420, outputTokens: 30, cacheReadTokens: 2_350, cacheWriteTokens: 70,
    }),
  ]);
  const terminal = scriptedTerminal(['Why is the total wrong?', 'How do I fix it?']);

  await chat(terminal, model, copyOfProject(), 'session-1');

  expect(terminal.transcript).toContain(
    '[tokens] 2 calls · input 4,450 (cached 2,000 = 45%, written to cache 2,250) · output 100',
  );
  expect(terminal.transcript).toContain(
    '[tokens] 1 call · input 2,420 (cached 2,350 = 97%, written to cache 70) · output 30',
  );
  saveTranscript('usage', terminal.transcript);
});

test('says so when the provider does not report cache counts', async () => {
  const terminal = scriptedTerminal(['hi']);

  await chat(terminal, new MockOllama(say('Hello.')), copyOfProject(), 'session-1');

  expect(terminal.transcript).toContain('[tokens] 1 call · input 10 (cache not reported) · output 5');
});

test('counts the calls of helper agents too', async () => {
  const main = new MockOllama([useTools({ name: 'ask_explorer', input: { task: 'Look.' } }), say('Done.')]);
  const helper = new MockOllama(say('The report.'));
  const terminal = scriptedTerminal(['Explore.']);

  await chat(terminal, main, copyOfProject(), 'session-1', [], helper);

  expect(terminal.transcript).toContain('[tokens] 3 calls · input 30');
});

test('the meter keeps unknown apart from zero, and starts again after take()', () => {
  const meter = createUsageMeter();
  const response = (tokens: object) =>
    meter.observer.onEvent?.({} as never, 'llm.response', { tokens } as never);

  response({ input: 100, output: 10 });
  expect(meter.take()).toEqual({ calls: 1, input: 100, output: 10, cacheRead: undefined, cacheWrite: undefined });

  response({ input: 100, output: 10, cacheRead: 0 });
  response({ input: 200, output: 10, cacheRead: 150, cacheWrite: 50 });
  meter.observer.onEvent?.({} as never, 'tool.call', {} as never);
  expect(meter.take()).toEqual({ calls: 2, input: 300, output: 20, cacheRead: 150, cacheWrite: 50 });
  expect(meter.take().calls).toBe(0);
});

test('the cost factor follows the price formula', () => {
  const usage = (input: number, cacheRead?: number, cacheWrite?: number): Usage => ({
    calls: 1, input, output: 0, cacheRead, cacheWrite,
  });

  // No cache: full price.
  expect(inputCostFactor(usage(1_000))).toBe(1);
  // Everything read from the cache: a tenth of the price.
  expect(inputCostFactor(usage(1_000, 1_000, 0))).toBeCloseTo(0.1);
  // The first call writes: it costs more than no cache.
  expect(inputCostFactor(usage(1_000, 0, 1_000))).toBeCloseTo(1.25);
  // 900 read, 50 written, 50 plain: (50 + 90 + 62.5) / 1000.
  expect(inputCostFactor(usage(1_000, 900, 50))).toBeCloseTo(0.2025);
  expect(describeUsage(usage(0))).toBe('1 call · input 0 (cache not reported) · output 0');
});

const exporter = new InMemorySpanExporter();
const tracing = startTracing(new SimpleSpanProcessor(exporter));
afterAll(() => tracing.shutdown());

test('the cache counts are on the chat span of the trace', async () => {
  const model = new MockOllama(
    costing(say('Hello.'), { inputTokens: 2_420, outputTokens: 30, cacheReadTokens: 2_350, cacheWriteTokens: 70 }),
  );

  await chat(scriptedTerminal(['hi']), model, copyOfProject(), 'session-1', [], model, tracing.observer);

  const call = exporter.getFinishedSpans().find((span) => span.name === 'chat mock');
  expect(call?.attributes).toMatchObject({
    'gen_ai.usage.input_tokens': 2_420,
    'gen_ai.usage.output_tokens': 30,
    'gen_ai.usage.cache_read.input_tokens': 2_350,
    'gen_ai.usage.cache_write.input_tokens': 70,
  });
});
