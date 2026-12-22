#!/usr/bin/env bash
# The command shown on the tool loop guide.
set -euo pipefail

# #region run
HARNESS_PROVIDER=ollama HARNESS_MODEL=qwen3:4b pnpm exec tsx main.ts
# #endregion run
