// #region config
import { defineConfig } from '@noetaris/harness-cli';
import { LocalFileTraceStore } from '@noetaris/harness-recorder';
import { LocalFileSessionStore } from '@noetaris/harness-store';
// Your agent's file.
import { createOrders, schema } from '../record-and-playback/recording.ts';

// A function, so that it can read the environment when a command starts.
export default defineConfig(() => {
  const dir = process.env.ORDERS_DATA_DIR;
  if (!dir) throw new Error('set ORDERS_DATA_DIR');
  const { agent, recorder } = createOrders(dir, 'v1');

  return {
    // For "harness debug": the agent to run.
    agent,
    // For "harness playback": the schema, and where the sessions and the records are.
    schema,
    sessionStore: new LocalFileSessionStore({ dir: `${dir}/sessions` }),
    traceStore: new LocalFileTraceStore({ dir: `${dir}/traces` }),
    version: 'v1',
    // Called when the command ends: write the last records.
    close: () => recorder.flush(),
  };
});
// #endregion config
