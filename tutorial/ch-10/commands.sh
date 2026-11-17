#!/usr/bin/env bash
# The commands shown on the tutorial page.
set -euo pipefail

# #region start
HARNESS_PROVIDER=ollama HARNESS_MODEL=qwen3:4b pnpm start path/to/a/project
# #endregion start

# #region fallback
HARNESS_PROVIDER=anthropic HARNESS_MODEL=<model name> \
HARNESS_FALLBACK_PROVIDER=ollama HARNESS_FALLBACK_MODEL=qwen3:4b \
pnpm start path/to/a/project
# #endregion fallback
