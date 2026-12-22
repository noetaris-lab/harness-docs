#!/usr/bin/env bash
# The commands shown on the tutorial page.
set -euo pipefail

# #region setup
mkdir coding-agent && cd coding-agent
pnpm init
pnpm pkg set type=module
pnpm pkg set scripts.start="tsx src/main.ts"
pnpm pkg set scripts.typecheck="tsc --noEmit"
pnpm add @noetaris/harness @noetaris/harness-types @noetaris/harness-ollama
pnpm add -D typescript tsx @types/node
mkdir src
# #endregion setup

# #region start
HARNESS_PROVIDER=ollama HARNESS_MODEL=qwen3:4b pnpm start
# #endregion start
