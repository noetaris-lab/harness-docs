import { InMemorySessionStore } from '@noetaris/harness-store';
import { trace } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace-node';
import { expect, test } from 'vitest';
import { saveOutput } from '../../../_shared/capture.ts';
import { spanTree, startTestTelemetry } from '../testing.ts';
import { createEditor, createResearcher, createWriter, resumeInSameTrace } from './agents.ts';

const telemetry = startTestTelemetry('newsroom');

/** Gives each trace id a short name in the order it first appears: T1, T2, … */
function traceNames() {
  const names = new Map<string, string>();
  return (traceId: string) => names.get(traceId) ?? (names.set(traceId, `T${names.size + 1}`), names.get(traceId)!);
}

/** One line for a root span: its trace, its links, and the attributes that tie runs together. */
function describeRoot(span: ReadableSpan, name: (traceId: string) => string): string {
  const traceName = name(span.spanContext().traceId);
  const links = span.links.map((link) => `${link.attributes?.['harness.link.type']} -> ${name(link.context.traceId)}`);
  const keys = Object.keys(span.attributes).filter((key) => /^harness\.(resumed_from|continued_from|branched_from|request)\./.test(key));
  return [`${traceName}  ${span.name}`, `    link: ${links.join(', ') || 'none'}`, ...keys.map((key) => (key === 'harness.request.id' ? `    ${key} = ${span.attributes[key]}` : `    ${key}`))].join('\n');
}

const roots = (spans: ReadableSpan[]) => spans.filter((span) => span.name.startsWith('invoke_agent'));

test('each run of a session is its own trace, linked to the run before it', async () => {
  const store = new InMemorySessionStore();
  const writer = createWriter(store);
  const observer = telemetry.observer;

  // #region session
  // Run 1 pauses on the question. Run 2 answers it. Run 3 is a new turn.
  await writer.run({ topic: 'tea' }, { sessionId: 'article-1', requestId: 'req-1', observer });
  await writer.resume(true, 'article-1', 'publish', { observer });
  await writer.run({ topic: 'coffee' }, { sessionId: 'article-1', requestId: 'req-2', observer });
  // #endregion session

  const name = traceNames();
  const text = roots(telemetry.takeSpans()).map((span) => describeRoot(span, name)).join('\n');
  expect(text).toContain('T2  invoke_agent writer\n    link: resumed_from -> T1');
  expect(text).toContain('T3  invoke_agent writer\n    link: continued_from -> T2');
  saveOutput(import.meta.url, 'session', text);
});

test('every root span of one request has the request id', async () => {
  const writer = createWriter(new InMemorySessionStore());
  await writer.run({ topic: 'tea' }, { sessionId: 's', requestId: 'req-1', observer: telemetry.observer });
  await writer.resume(true, 's', 'publish', { observer: telemetry.observer });

  const ids = roots(telemetry.takeSpans()).map((span) => span.attributes['harness.request.id']);

  expect(ids).toEqual(['req-1', 'req-1']);
});

test('a sub agent that gets the observer is inside the trace of its caller', async () => {
  const editor = createEditor(createResearcher(), telemetry.observer);

  await editor.run({ topic: 'tea' }, { observer: telemetry.observer });

  const spans = telemetry.takeSpans();
  const tree = spanTree(spans);
  expect(tree).toBe(['invoke_agent editor', '  harness.step research', '    invoke_agent researcher', '      harness.step search'].join('\n'));
  expect(new Set(spans.map((span) => span.spanContext().traceId)).size).toBe(1);
  saveOutput(import.meta.url, 'sub-agent', tree);
});

test('a sub agent without the observer leaves no spans', async () => {
  const silent = createEditor(createResearcher(), {});

  await silent.run({ topic: 'tea' }, { observer: telemetry.observer });

  expect(spanTree(telemetry.takeSpans())).toBe(['invoke_agent editor', '  harness.step research'].join('\n'));
});

test('with a parent context the resumed run joins the trace of the paused run', async () => {
  const store = new InMemorySessionStore();
  const writer = createWriter(store);
  await writer.run({ topic: 'tea' }, { sessionId: 'article-2', observer: telemetry.observer });

  await resumeInSameTrace(writer, store, trace.getTracer('newsroom'), 'article-2', 'publish', true);

  const [first, second] = roots(telemetry.takeSpans());
  expect(second!.spanContext().traceId).toBe(first!.spanContext().traceId);
  expect(second!.parentSpanContext?.spanId).toBe(first!.spanContext().spanId);
  expect(second!.links[0]?.attributes?.['harness.link.type']).toBe('resumed_from');
});
