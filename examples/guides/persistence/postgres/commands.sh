#!/usr/bin/env bash
# The commands shown on the store guides.
set -euo pipefail

# #region install-postgres
pnpm add @noetaris/harness-store-postgres pg
pnpm add -D @types/pg
# #endregion install-postgres

# #region database-postgres
# A database for a first try, and the URL that the samples read.
docker run --name harness-postgres -e POSTGRES_PASSWORD=secret -p 5432:5432 -d postgres:17
export DATABASE_URL=postgres://postgres:secret@localhost:5432/postgres
# #endregion database-postgres

# #region install-redis
pnpm add @noetaris/harness-store-redis ioredis
# #endregion install-redis

# #region database-redis
# A Redis server for a first try, and the URL that the samples read.
docker run --name harness-redis -p 6379:6379 -d redis:7
export REDIS_URL=redis://localhost:6379
# #endregion database-redis
