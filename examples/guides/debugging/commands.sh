#!/usr/bin/env bash
# The commands shown on the debugging guides.
set -euo pipefail

# #region install-recorder
pnpm add @noetaris/harness-recorder @noetaris/harness-store
# #endregion install-recorder

# #region install-cli
pnpm add -D @noetaris/harness-cli
pnpm add @noetaris/harness @noetaris/harness-recorder
# #endregion install-cli

# #region cli-env
export ORDERS_DATA_DIR=./data
# #endregion cli-env

# #region cli-inspect
pnpm exec harness inspect
# #endregion cli-inspect

# #region cli-debug
pnpm exec harness debug --session debug-order-1 --input '{"items":["tea","cup","pot"]}'
# #endregion cli-debug

# #region cli-playback
pnpm exec harness playback --session debug-order-1
# #endregion cli-playback

# #region cli-json
printf '%s\n' 'state after 1 total' 'bogus' | pnpm exec harness playback --session debug-order-1 --json
# #endregion cli-json
