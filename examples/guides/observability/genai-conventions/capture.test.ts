import { SpanStatusCode, trace } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace-node';
import { expect, test } from 'vitest';
import { saveOutput } from '../../../_shared/capture.ts';
import { callTools, scripted } from '../../../_shared/scripted.ts';
import { startTestTelemetry } from '../testing.ts';
import { createCapturingObserver, createOrderAgent } from './capture.ts';

const telemetry = startTestTelemetry('shop');
const question = { messages: [{ role: 'user' as const, content: 'Where is order A-17?' }] };
const response = () => callTools([{ name: 'look_up_order', input: { orderId: 'A-17' } }], 'Let me check.', { inputTokens: 42, outputTokens: 7 });

/** The attributes of a span as lines, without the ids that change on every run. */
function attributes(span: ReadableSpan, prefix: string[]): string {
  return Object.entries(span.attributes)
    .filter(([key]) => prefix.some((start) => key.startsWith(start)))
    .filter(([key]) => !key.endsWith('run.id'))
    .map(([key, value]) => `  ${key} = ${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join('\n');
}

test('by default the spans carry names and counts, and no content', async () => {
  const agent = createOrderAgent(scripted([response()]), { captureToolIO: false });

  await agent.run(question, { sessionId: 'chat-1', observer: telemetry.observer });

  const spans = telemetry.takeSpans();
  const text = spans
    .filter((span) => !span.name.startsWith('harness.step'))
    .map((span) => `${span.name}\n${attributes(span, ['gen_ai.'])}`)
    .join('\n\n');
  expect(text).toContain('gen_ai.usage.input_tokens = 42');
  expect(text).toContain('gen_ai.response.finish_reasons = ["tool_call"]');
  expect(text).toContain('gen_ai.conversation.id = chat-1');
  expect(text).not.toContain('A-17');
  expect(text).not.toContain('shop assistant');
  saveOutput(import.meta.url, 'default', text);
});

test('content is recorded only when the producer and the extension both allow it', async () => {
  const run = async (adapterCaptures: boolean, observerCaptures: boolean) => {
    const model = scripted([response()], { captureIO: adapterCaptures });
    const observer = observerCaptures ? createCapturingObserver(trace.getTracer('shop')) : telemetry.observer;
    await createOrderAgent(model, { captureToolIO: adapterCaptures }).run(question, { sessionId: 'chat-1', observer });
    return telemetry.takeSpans();
  };
  const content = (spans: ReadableSpan[]) =>
    spans.flatMap((span) => Object.keys(span.attributes)).filter((key) => /messages|instructions|definitions|arguments|call\.result/.test(key));

  expect(content(await run(true, false))).toEqual([]);
  expect(content(await run(false, true))).toEqual([]);

  const spans = await run(true, true);
  expect(content(spans).sort()).toEqual([
    'gen_ai.input.messages',
    'gen_ai.output.messages',
    'gen_ai.system_instructions',
    'gen_ai.tool.call.arguments',
    'gen_ai.tool.call.result',
    'gen_ai.tool.definitions',
  ]);
  const text = spans
    .filter((span) => !span.name.startsWith('harness.step') && !span.name.startsWith('invoke_agent'))
    .map((span) => `${span.name}\n${attributes(span, ['gen_ai.input', 'gen_ai.output', 'gen_ai.system', 'gen_ai.tool.definitions', 'gen_ai.tool.call.arguments', 'gen_ai.tool.call.result'])}`)
    .join('\n\n');
  saveOutput(import.meta.url, 'captured', text);
});

test('a failed tool ends its span as an error with the error type', async () => {
  const model = scripted([callTools([{ name: 'look_up_order', input: { orderId: 'A-17' } }])]);
  const agent = createOrderAgent(model, { captureToolIO: false, failTool: new RangeError('no such order') });

  const outcome = await agent.run(question, { observer: telemetry.observer });

  const tool = telemetry.takeSpans().find((span) => span.name.startsWith('execute_tool'));
  expect(outcome.signal).toBe('$error');
  expect(tool?.status.code).toBe(SpanStatusCode.ERROR);
  expect(tool?.attributes['error.type']).toBe('RangeError');
});
