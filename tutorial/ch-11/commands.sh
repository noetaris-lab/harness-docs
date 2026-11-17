#!/usr/bin/env bash
# The commands shown on the tutorial page.
set -euo pipefail

# #region install
pnpm add -D vitest @noetaris/harness-testing
pnpm pkg set scripts.test="vitest run"
# #endregion install

# #region test
pnpm test
# #endregion test
