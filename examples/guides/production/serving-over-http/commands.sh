#!/usr/bin/env bash
# The commands shown on the HTTP guide.
set -euo pipefail

# #region install
pnpm add @noetaris/harness-store
# #endregion install

# #region run
HARNESS_PROVIDER=ollama HARNESS_MODEL=qwen3:4b pnpm exec tsx main.ts
# #endregion run

# #region curl
curl -i -X POST localhost:3000/sessions/s1/messages -d '{"text":"When do you open?"}'
curl -i localhost:3000/sessions/s1
# #endregion curl
