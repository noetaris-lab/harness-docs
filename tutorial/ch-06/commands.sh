#!/usr/bin/env bash
# The commands shown on the tutorial page.
set -euo pipefail

# #region install
pnpm add @noetaris/harness-mcp @modelcontextprotocol/sdk
# #endregion install

# #region config
mkdir -p path/to/a/project/.coding-agent
cp mcp.example.json path/to/a/project/.coding-agent/mcp.json
# #endregion config

# #region start
HARNESS_PROVIDER=ollama HARNESS_MODEL=qwen3:4b pnpm start path/to/a/project
# #endregion start
