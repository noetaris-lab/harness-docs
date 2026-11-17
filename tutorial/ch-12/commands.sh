#!/usr/bin/env bash
# The commands shown on the tutorial page.
set -euo pipefail

# #region install
pnpm add @noetaris/harness-otel @noetaris/harness-otel-genai \
  @opentelemetry/api @opentelemetry/sdk-trace-node \
  @opentelemetry/exporter-trace-otlp-http @opentelemetry/resources
# #endregion install

# #region jaeger
docker run -d --rm --name jaeger -p 16686:16686 -p 4318:4318 jaegertracing/all-in-one:latest
# #endregion jaeger

# #region start
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 \
HARNESS_PROVIDER=ollama HARNESS_MODEL=qwen3:4b pnpm start path/to/a/project
# #endregion start

# #region stop
docker stop jaeger
# #endregion stop
