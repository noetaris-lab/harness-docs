#!/usr/bin/env bash
# The commands shown on the tutorial page.
set -euo pipefail

# #region start
HARNESS_PROVIDER=ollama HARNESS_MODEL=qwen3:4b pnpm start path/to/a/project
# #endregion start

# #region helper-model
HARNESS_PROVIDER=ollama HARNESS_MODEL=gemma4:e4b HARNESS_HELPER_MODEL=qwen3:4b pnpm start path/to/a/project
# #endregion helper-model
