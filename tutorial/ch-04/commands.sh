#!/usr/bin/env bash
# The commands shown on the tutorial page.
set -euo pipefail

# #region install
pnpm add @noetaris/harness-store
# #endregion install

# #region start
HARNESS_PROVIDER=ollama HARNESS_MODEL=qwen3:4b pnpm start path/to/a/project
# #endregion start

# #region continue
HARNESS_PROVIDER=ollama HARNESS_MODEL=qwen3:4b pnpm start path/to/a/project <session id>
# #endregion continue
