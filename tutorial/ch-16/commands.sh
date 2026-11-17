#!/usr/bin/env bash
# The commands shown on the tutorial page.
set -euo pipefail

# #region up
docker compose up --build -d
# #endregion up

# #region sim
pnpm sim
# #endregion sim

# #region logs
docker compose logs worker-b
# #endregion logs

# #region down
docker compose down -v
# #endregion down
