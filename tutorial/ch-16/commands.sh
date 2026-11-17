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

# #region runs
docker compose exec -T postgres psql -U agent -d agent -A -F ' | ' -c "
  select version,
         run::json->>'phase' as phase,
         coalesce(run::json->'step'->>'step', run::json->>'step', '-') as next_step,
         run::json->'metadata'->>'instanceId' as worker
  from session_runs where agent_id = 'coding-agent' order by version"
# #endregion runs

# #region down
docker compose down -v
# #endregion down
