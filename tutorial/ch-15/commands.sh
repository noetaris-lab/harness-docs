#!/usr/bin/env bash
# The commands shown on the tutorial page.
set -euo pipefail

# #region install
pnpm add @noetaris/harness-store-postgres pg
pnpm add -D @types/pg
# #endregion install

# #region up
docker compose up --build -d
# #endregion up

# #region sim
GITHUB_URL=http://localhost:14010 pnpm sim
# #endregion sim

# #region restart
docker compose restart worker
# #endregion restart

# #region logs
docker compose logs worker
# #endregion logs

# #region down
docker compose down -v
# #endregion down
