#!/usr/bin/env bash
# The commands shown on the tutorial page.
set -euo pipefail

# #region install
pnpm add @noetaris/harness-recorder
pnpm add -D @noetaris/harness-cli
# #endregion install

# #region env
export CODING_AGENT_PROJECT=path/to/a/project
export HARNESS_PROVIDER=ollama HARNESS_MODEL=qwen3:4b
# #endregion env

# #region inspect
pnpm exec harness inspect
# #endregion inspect

# #region playback
pnpm exec harness playback --session <session id>
# #endregion playback

# #region debug
pnpm exec harness debug --session debug-1 \
  --input '{"messages":[{"role":"user","content":"Fix the cart total."}]}'
# #endregion debug
