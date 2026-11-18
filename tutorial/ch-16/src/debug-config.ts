import type { LLM } from '@noetaris/harness-types';
import { createCodingAgent, schema } from './agent.ts';
import { createRunRecorder, createSessionStore, createTraceStore } from './sessions.ts';

// #region config
/**
 * What the `harness` command line tool needs to debug the agent and to play back its sessions:
 * the agent, its state fields, and the two stores of one project folder.
 */
export function debugConfig(root: string, model: LLM) {
  const sessionStore = createSessionStore(root);
  // Record debug runs too, so they can be played back like any other run.
  const recorder = createRunRecorder(root);
  return {
    agent: createCodingAgent(root, sessionStore, [], model, { observer: recorder }),
    // The resources of a debug run. The model is a `runtime()` slot, so each run needs it.
    resources: () => ({ model }),
    schema,
    sessionStore,
    traceStore: createTraceStore(root),
    // Write the last records before the tool exits.
    close: () => recorder.flush(),
  };
}
// #endregion config
