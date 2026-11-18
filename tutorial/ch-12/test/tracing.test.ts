import { MockOllama } from '@noetaris/harness-ollama';
import { InMemorySpanExporter, SimpleSpanProcessor, type ReadableSpan } from '@opentelemetry/sdk-trace-node';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { chat } from '../src/chat.ts';
import { startTracing } from '../src/tracing.ts';
import { copyOfProject, saveTranscript, say, scriptedTerminal, useTools } from './support.ts';

// Keep the spans in memory. No collector is needed.
const exporter = new InMemorySpanExporter();
const tracing = startTracing(new SimpleSpanProcessor(exporter));
beforeEach(() => exporter.reset());
afterAll(() => tracing.shutdown());

/** The spans as an indented tree. */
function tree(spans: ReadableSpan[], show: (span: ReadableSpan) => string = (span) => span.name): string {
  const isBranch = (span: ReadableSpan) => span.name.startsWith('harness.branch');
  const ids = new Set(spans.map((span) => span.spanContext().spanId));
  // The children of one span, in order. Only spans with the same parent are compared with each
  // other: branches of a fork start at almost the same time, so they go by name, and all other
  // spans go by start time.
  const childrenOf = (parentId: string | undefined) =>
    spans
      .filter((span) => {
        const parent = span.parentSpanContext?.spanId;
        return parentId === undefined ? parent === undefined || !ids.has(parent) : parent === parentId;
      })
      .sort((a, b) =>
        isBranch(a) && isBranch(b)
          ? a.name.localeCompare(b.name)
          : a.startTime[0] - b.startTime[0] || a.startTime[1] - b.startTime[1],
      );
  const lines: string[] = [];
  const walk = (parentId: string | undefined, depth: number) => {
    for (const span of childrenOf(parentId)) {
      lines.push(`${'  '.repeat(depth)}${show(span)}`);
      walk(span.spanContext().spanId, depth + 1);
    }
  };
  walk(undefined, 0);
  return lines.join('\n');
}

test('one turn becomes one trace: steps, model calls and tool calls', async () => {
  const model = new MockOllama([
    useTools({ name: 'read_file', input: { path: 'src/cart.ts' } }),
    say('`total` ignores the quantity.'),
  ]);

  await chat(scriptedTerminal(['Why is the total wrong?']), model, copyOfProject(), 'session-1', [], model, tracing.observer);

  const spans = exporter.getFinishedSpans();
  expect(new Set(spans.map((span) => span.spanContext().traceId)).size).toBe(1);
  const text = tree(spans);
  expect(text.split('\n')[0]).toBe('invoke_agent coding-agent');
  expect(text).toContain('    execute_tool read_file');
  expect(spans.filter((span) => span.name === 'chat mock')).toHaveLength(2);
  saveTranscript('trace', text);
});

test('spans carry the session, the step outcome and the token counts', async () => {
  const model = new MockOllama(say('Hello.'));

  await chat(scriptedTerminal(['hi']), model, copyOfProject(), 'session-1', [], model, tracing.observer);

  const spans = exporter.getFinishedSpans();
  const root = spans.find((span) => span.name === 'invoke_agent coding-agent');
  expect(root?.attributes).toMatchObject({
    'harness.agent.id': 'coding-agent',
    'harness.session.id': 'session-1',
    'harness.run.signal': 'answer',
    'gen_ai.conversation.id': 'session-1',
  });
  const think = spans.find((span) => span.name === 'harness.step think');
  expect(think?.attributes).toMatchObject({
    'harness.step.outcome': 'ok',
    'harness.step.signal': 'answer',
    'harness.step.next.kind': 'end',
  });
  const call = spans.find((span) => span.name === 'chat mock');
  expect(call?.attributes).toMatchObject({
    'gen_ai.operation.name': 'chat',
    'gen_ai.usage.input_tokens': 10,
    'gen_ai.usage.output_tokens': 5,
  });
  const lines = [root, think, call].map((span) =>
    [span!.name, ...Object.entries(span!.attributes).map(([key, value]) => `  ${key} = ${String(value)}`)].join('\n'),
  );
  saveTranscript(
    'attributes',
    lines.join('\n').replace(/harness\.run\.id = .*/g, 'harness.run.id = <run id>'),
  );
});

test("a helper agent's run is inside the trace of the agent that called it", async () => {
  const main = new MockOllama([
    useTools({ name: 'ask_explorer', input: { task: 'Where are coupons applied?' } }),
    say('In `applyDiscount`.'),
  ]);
  const helper = new MockOllama([
    useTools({ name: 'grep', input: { text: 'applyDiscount' } }),
    say('`applyDiscount` in src/discount.ts.'),
  ]);

  await chat(scriptedTerminal(['How do coupons work?']), main, copyOfProject(), 'session-1', [], helper, tracing.observer);

  const spans = exporter.getFinishedSpans();
  expect(new Set(spans.map((span) => span.spanContext().traceId)).size).toBe(1);
  const text = tree(spans);
  expect(text).toMatch(/^ {8}invoke_agent explorer$/m);
  expect(text).toMatch(/^ {12}execute_tool grep$/m);
  saveTranscript('trace-helper', text);
});

test('a failed model call is marked as an error on its span', async () => {
  const broken = { invoke: async () => Promise.reject(new Error('model is down')) };

  await chat(scriptedTerminal(['hi']), broken, copyOfProject(), 'session-1', [], broken, tracing.observer);

  const think = exporter.getFinishedSpans().find((span) => span.name === 'harness.step think');
  expect(think?.status.message).toBe('Error: model is down');
  expect(think?.attributes['harness.step.outcome']).toBe('error');
});

test('without an observer the agent works as before', async () => {
  const terminal = scriptedTerminal(['hi']);

  await chat(terminal, new MockOllama(say('Hello.')), copyOfProject(), 'session-1');

  expect(terminal.transcript).toContain('Hello.');
  expect(exporter.getFinishedSpans()).toEqual([]);
});
