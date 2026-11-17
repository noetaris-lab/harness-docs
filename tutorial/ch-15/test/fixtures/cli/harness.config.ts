// The config the tests give to the `harness` command line tool: the same agent and stores as
// harness.config.ts, with a scripted model in place of a real one.
import { defineConfig } from '@noetaris/harness-cli';
import { MockOllama } from '@noetaris/harness-ollama';
import { debugConfig } from '../../../src/debug-config.ts';
import { badRun } from '../../support.ts';

export default defineConfig(() => {
  const root = process.env.CODING_AGENT_PROJECT;
  if (!root) throw new Error('set CODING_AGENT_PROJECT to the project folder');
  const model = new MockOllama(badRun());
  return debugConfig(root, model);
});
