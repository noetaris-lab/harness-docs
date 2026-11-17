#!/usr/bin/env bash
# The commands shown on the observability guides.
set -euo pipefail

# #region install-otel
pnpm add @noetaris/harness-otel @noetaris/harness-otel-genai \
  @opentelemetry/api @opentelemetry/sdk-trace-node @opentelemetry/sdk-metrics \
  @opentelemetry/resources \
  @opentelemetry/exporter-trace-otlp-http @opentelemetry/exporter-metrics-otlp-http
# #endregion install-otel
