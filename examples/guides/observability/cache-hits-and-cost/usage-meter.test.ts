import { expect, test } from 'vitest';
import { saveOutput } from '../../../_shared/capture.ts';
import { say, scripted } from '../../../_shared/scripted.ts';
import { createAssistant } from '../../providers/assistant.ts';
import { startTestTelemetry } from '../testing.ts';
import { cacheHitRate, cost, createUsageMeter, type Prices } from './usage-meter.ts';

const telemetry = startTestTelemetry('support');

/** Three calls with a long shared prefix: the first writes the cache, the next two read it. */
const threeCalls = () =>
  scripted([
    say('one', { inputTokens: 5_200, outputTokens: 80, cacheReadTokens: 0, cacheWriteTokens: 5_000 }),
    say('two', { inputTokens: 5_300, outputTokens: 60, cacheReadTokens: 5_000, cacheWriteTokens: 0 }),
    say('three', { inputTokens: 5_450, outputTokens: 90, cacheReadTokens: 5_000, cacheWriteTokens: 0 }),
  ]);

test('the meter adds up tokens, and gives the hit rate and the cost', async () => {
  const assistant = createAssistant(threeCalls());

  // #region use
  const meter = createUsageMeter();
  for (const question of ['first', 'second', 'third']) {
    await assistant.run({ messages: [{ role: 'user', content: question }] }, { observer: meter.observer });
  }
  // The key is the model id. The sample uses a mock model, whose id is "mock".
  const usage = meter.usage().get('mock')!;
  // #endregion use

  // #region cost-use
  // Prices for one million tokens, made up for this sample. Use your provider's real price list.
  const EXAMPLE_PRICES: Prices = { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 };
  const money = cost(usage, EXAMPLE_PRICES);
  // #endregion cost-use

  const lines = [
    `calls:        ${usage.calls}`,
    `input:        ${usage.input} tokens`,
    `  from cache: ${usage.cacheRead}`,
    `  to cache:   ${usage.cacheWrite}`,
    `output:       ${usage.output} tokens`,
    `hit rate:     ${(cacheHitRate(usage) * 100).toFixed(1)} %`,
    `cost:         ${money.actual.toFixed(4)}`,
    `no cache:     ${money.withoutCache.toFixed(4)}`,
    `saved:        ${money.saved.toFixed(4)}`,
  ];
  expect(usage).toEqual({ calls: 3, input: 15_950, output: 230, cacheRead: 10_000, cacheWrite: 5_000, cacheUnknown: false });
  expect(cacheHitRate(usage)).toBeCloseTo(0.627, 3);
  expect(money.actual).toBeLessThan(money.withoutCache);
  saveOutput(import.meta.url, 'usage', lines.join('\n'));
});

test('a call that reports no cache counts is marked, not counted as zero hits', async () => {
  const meter = createUsageMeter();
  await createAssistant(scripted([say('hi')])).run({ messages: [{ role: 'user', content: 'hello' }] }, { observer: meter.observer });

  expect(meter.usage().get('mock')).toMatchObject({ cacheRead: 0, cacheUnknown: true });
});

test('with OpenTelemetry the same counts are on the chat spans and in the metrics', async () => {
  const assistant = createAssistant(threeCalls());
  for (const question of ['first', 'second', 'third']) {
    await assistant.run({ messages: [{ role: 'user', content: question }] }, { observer: telemetry.observer });
  }

  const chats = telemetry.takeSpans().filter((span) => span.name.startsWith('chat'));
  const spanLines = chats.map((span) =>
    ['gen_ai.usage.input_tokens', 'gen_ai.usage.cache_read.input_tokens', 'gen_ai.usage.cache_write.input_tokens']
      .map((key) => `${key.replace('gen_ai.usage.', '')}=${span.attributes[key]}`)
      .join('  '),
  );
  expect(spanLines[1]).toBe('input_tokens=5300  cache_read.input_tokens=5000  cache_write.input_tokens=0');

  const metrics = await telemetry.readMetrics();
  const total = (name: string) => metrics.find((metric) => metric.name === name)?.points.reduce((sum, point) => sum + Number(point.value), 0);
  const metricLines = [
    'gen_ai.client.inference.usage.input_tokens',
    'gen_ai.client.inference.usage.cache_read.input_tokens',
    'gen_ai.client.inference.usage.cache_write.input_tokens',
    'gen_ai.client.inference.usage.output_tokens',
  ].map((name) => `${name} = ${total(name)}`);
  expect(metricLines[1]).toBe('gen_ai.client.inference.usage.cache_read.input_tokens = 10000');
  saveOutput(import.meta.url, 'otel', ['chat spans:', ...spanLines.map((line) => `  ${line}`), '', 'counters:', ...metricLines.map((line) => `  ${line}`)].join('\n'));
});
