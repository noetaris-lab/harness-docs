#!/usr/bin/env bash
# The commands shown on the tutorial page.
set -euo pipefail

# #region start
HARNESS_PROVIDER=ollama HARNESS_MODEL=gemma4:e4b pnpm start path/to/a/project
# #endregion start
