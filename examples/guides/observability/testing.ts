// Helpers for the observability samples: keep spans and metrics in memory, and print them.
import { AggregationTemporality, InMemoryMetricExporter, PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { InMemorySpanExporter, SimpleSpanProcessor, type ReadableSpan } from '@opentelemetry/sdk-trace-node';
import { startTelemetry } from './opentelemetry-setup/telemetry.ts';

/** Telemetry that keeps everything in memory. One per test file: OpenTelemetry is set up per process. */
export function startTestTelemetry(serviceName = 'docs-sample') {
  const spans = new InMemorySpanExporter();
  const metrics = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
  const reader = new PeriodicExportingMetricReader({ exporter: metrics, exportIntervalMillis: 3_600_000 });
  const telemetry = startTelemetry({ serviceName, spanProcessor: new SimpleSpanProcessor(spans), metricReader: reader });

  return {
    ...telemetry,
    spans,
    /** The finished spans since the last call, oldest first. */
    takeSpans(): ReadableSpan[] {
      const finished = spans.getFinishedSpans();
      spans.reset();
      return [...finished].sort((a, b) => a.startTime[0] - b.startTime[0] || a.startTime[1] - b.startTime[1]);
    },
    /** Every metric recorded so far: its name, and its data points with their attributes. */
    async readMetrics(): Promise<Array<{ name: string; unit: string; points: Array<{ attributes: Record<string, unknown>; value: unknown }> }>> {
      await reader.forceFlush();
      const latest = metrics.getMetrics().at(-1);
      return (latest?.scopeMetrics ?? []).flatMap((scope) =>
        scope.metrics.map((metric) => ({
          name: metric.descriptor.name,
          unit: metric.descriptor.unit,
          points: metric.dataPoints.map((point) => ({ attributes: { ...point.attributes }, value: point.value })),
        })),
      );
    },
  };
}

/** The spans as an indented tree. `show` chooses the text of each line. */
export function spanTree(spans: ReadableSpan[], show: (span: ReadableSpan) => string = (span) => span.name): string {
  const ids = new Set(spans.map((span) => span.spanContext().spanId));
  const isBranch = (span: ReadableSpan) => span.name.startsWith('harness.branch');
  // Branches of a fork start at almost the same time: list them by name.
  const ordered = [...spans].sort((a, b) => (isBranch(a) && isBranch(b) ? a.name.localeCompare(b.name) : 0));
  const lines: string[] = [];
  const walk = (parentId: string | undefined, depth: number) => {
    for (const span of ordered) {
      const parent = span.parentSpanContext?.spanId;
      const isChild = parentId === undefined ? parent === undefined || !ids.has(parent) : parent === parentId;
      if (!isChild) continue;
      lines.push(`${'  '.repeat(depth)}${show(span)}`);
      walk(span.spanContext().spanId, depth + 1);
    }
  };
  walk(undefined, 0);
  return lines.join('\n');
}
