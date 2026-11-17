import { defineConfig } from '@noetaris/harness-cli';
import { debugConfig } from './src/debug-config.ts';
import { pickModel } from './src/pick-model.ts';

// The project folder comes from CODING_AGENT_PROJECT, the model from HARNESS_PROVIDER and
// HARNESS_MODEL, as for `pnpm start`.
export default defineConfig(async () => {
  const root = process.env.CODING_AGENT_PROJECT;
  if (!root) throw new Error('set CODING_AGENT_PROJECT to the project folder');
  return debugConfig(root, await pickModel());
});
