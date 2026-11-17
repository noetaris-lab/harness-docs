#!/usr/bin/env bash
# The commands shown on the store guides.
set -euo pipefail

# #region install-postgres
pnpm add @noetaris/harness-store-postgres pg
pnpm add -D @types/pg
# #endregion install-postgres

# #region install-redis
pnpm add @noetaris/harness-store-redis ioredis
# #endregion install-redis
