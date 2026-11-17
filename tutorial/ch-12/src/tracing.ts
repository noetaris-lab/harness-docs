import { createOtelObserver } from '@noetaris/harness-otel';
import { genai } from '@noetaris/harness-otel-genai';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor, NodeTracerProvider, type SpanProcessor } from '@opentelemetry/sdk-trace-node';

// #region tracing
/**
 * Sets up OpenTelemetry tracing and returns an observer for the agents.
 *
 * By default spans go to an OTLP endpoint over HTTP: `http://localhost:4318`, or the address in
 * `OTEL_EXPORTER_OTLP_ENDPOINT`. Tests pass their own processor to keep the spans in memory.
 */
export function startTracing(processor: SpanProcessor = new BatchSpanProcessor(new OTLPTraceExporter())) {
  const provider = new NodeTracerProvider({
    resource: resourceFromAttributes({ 'service.name': 'coding-agent' }),
    spanProcessors: [processor],
  });
  // Also installs a context manager, so a helper agent's spans go under the step that called it.
  provider.register();

  const observer = createOtelObserver(provider.getTracer('coding-agent'), {
    // Adds a span for each model call and each tool call.
    extensions: [genai()],
  });

  return {
    observer,
    /** Sends the spans that are still waiting, then stops. Call it before the program ends. */
    shutdown: () => provider.shutdown(),
  };
}
// #endregion tracing
