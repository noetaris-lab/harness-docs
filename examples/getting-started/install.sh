#!/usr/bin/env bash
# The commands shown on the Getting Started pages. A test checks that every
# package named here is a dependency of the samples.
set -euo pipefail

# #region project
mkdir my-agent && cd my-agent
pnpm init
pnpm pkg set type=module
pnpm add -D typescript tsx @types/node
# #endregion project

# #region core
pnpm add @noetaris/harness @noetaris/harness-types
# #endregion core

# #region anthropic
pnpm add @noetaris/harness-anthropic
export ANTHROPIC_API_KEY=...
# #endregion anthropic

# #region openai
pnpm add @noetaris/harness-openai @noetaris/harness-openai-models
export OPENAI_API_KEY=...
# #endregion openai

# #region google
pnpm add @noetaris/harness-google
export GEMINI_API_KEY=...
# #endregion google

# #region ollama
pnpm add @noetaris/harness-ollama
ollama pull qwen3:4b
# #endregion ollama

# #region run-ollama
HARNESS_PROVIDER=ollama HARNESS_MODEL=qwen3:4b pnpm exec tsx first-agent.ts
# #endregion run-ollama

# #region run-cloud
HARNESS_PROVIDER=anthropic HARNESS_MODEL=<model name> pnpm exec tsx first-agent.ts
HARNESS_PROVIDER=openai    HARNESS_MODEL=<model name> pnpm exec tsx first-agent.ts
HARNESS_PROVIDER=google    HARNESS_MODEL=<model name> pnpm exec tsx first-agent.ts
# #endregion run-cloud
