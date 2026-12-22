// #region config
import { defineConfig } from '@noetaris/harness-cli';
import { pickModel } from '../../../_shared/pick-model.ts';
// Your agent's file. This agent has a `runtime()` slot with the name `model`.
import { agent } from './chat-agent.ts';

export default defineConfig({
  agent,
  // For "harness debug": what you pass as the second argument of `agent.run`.
  resources: async () => ({ model: await pickModel() }),
});
// #endregion config
