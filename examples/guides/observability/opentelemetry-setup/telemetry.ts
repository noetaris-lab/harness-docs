import { createOtelObserver } from '@noetaris/harness-otel';
import { genai } from '@noetaris/harness-otel-genai';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { MeterProvider, PeriodicExportingMetricReader, type MetricReader } from '@opentelemetry/sdk-metrics';
import { BatchSpanProcessor, NodeTracerProvider, type SpanProcessor } from '@opentelemetry/sdk-trace-node';

export interface TelemetryOptions {
  serviceName: string;
  /** Where spans go. Default: an OTLP endpoint over HTTP (http://localhost:4318). */
  spanProcessor?: SpanProcessor;
  /** Where metrics go. Default: the same OTLP endpoint, every 60 seconds. */
  metricReader?: MetricReader;
}

// #region setup
/** Sets up OpenTelemetry once for the process, and returns the observer for your agents. */
export function startTelemetry(options: TelemetryOptions) {
  const resource = resourceFromAttributes({ 'service.name': options.serviceName });

  // Traces.
  const tracerProvider = new NodeTracerProvider({
    resource,
    spanProcessors: [options.spanProcessor ?? new BatchSpanProcessor(new OTLPTraceExporter())],
  });
  // Also installs a context manager: sub agents then appear inside the trace of their caller.
  tracerProvider.register();

  // Metrics.
  const meterProvider = new MeterProvider({
    resource,
    readers: [options.metricReader ?? new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter() })],
  });

  // The bridge: one observer that turns runs, steps, model calls and tool calls into spans
  // and metrics.
  const observer = createOtelObserver(tracerProvider.getTracer(options.serviceName), {
    meterProvider,
    extensions: [genai()],
  });

  return {
    observer,
    /** Sends what is still waiting, then stops. Call it before the process ends. */
    shutdown: async () => {
      await tracerProvider.shutdown();
      await meterProvider.shutdown();
    },
  };
}
// #endregion setup
