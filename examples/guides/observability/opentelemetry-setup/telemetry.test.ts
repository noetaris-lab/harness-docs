import { expect, test } from 'vitest';
import { saveOutput } from '../../../_shared/capture.ts';
import { callTools, say, scripted } from '../../../_shared/scripted.ts';
import { createToolAgent, weatherTools } from '../../tools/tool-loop/tool-loop.ts';
import { spanTree, startTestTelemetry } from '../testing.ts';

const telemetry = startTestTelemetry('weather-service');
const question = { messages: [{ role: 'user' as const, content: 'Is it raining in Hanoi?' }] };

test('one observer gives a trace of the run and the metrics', async () => {
  const model = scripted([callTools([{ name: 'get_weather', input: { city: 'Hanoi' } }]), say('Yes, it is raining.')]);
  const agent = createToolAgent(model, weatherTools);

  // #region use
  // Give the observer to a run…
  await agent.run(question, { observer: telemetry.observer });
  // #endregion use

  const spans = telemetry.takeSpans();
  const tree = spanTree(spans);
  expect(tree).toBe(
    [
      'invoke_agent tool-agent',
      '  harness.step think',
      '    chat mock',
      '  harness.step act',
      '    execute_tool get_weather',
      '  harness.step think',
      '    chat mock',
    ].join('\n'),
  );
  expect(spans[0]?.resource.attributes['service.name']).toBe('weather-service');
  saveOutput(import.meta.url, 'trace', tree);

  const metrics = await telemetry.readMetrics();
  const names = metrics.map((metric) => `${metric.name} (${metric.unit})`).sort();
  expect(names).toContain('harness.run.duration (s)');
  expect(names).toContain('gen_ai.client.operation.duration (s)');
  expect(names).toContain('gen_ai.execute_tool.duration (s)');
  saveOutput(import.meta.url, 'metrics', names.join('\n'));
});

test('without the observer nothing is recorded, and the agent works the same', async () => {
  const agent = createToolAgent(scripted([say('No.')]), weatherTools);

  const outcome = await agent.run(question, {});

  expect(outcome.signal).toBe('answer');
  expect(telemetry.takeSpans()).toEqual([]);
});
