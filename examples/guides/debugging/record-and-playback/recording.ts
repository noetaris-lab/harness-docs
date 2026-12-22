// #region schema
import { createAgent, createHarness, field } from '@noetaris/harness';
import { createRecorder, loadPlayback, LocalFileTraceStore, type Playback, type TraceRecord, type TraceStore } from '@noetaris/harness-recorder';
import { LocalFileSessionStore } from '@noetaris/harness-store';

/** The schema is exported: playback needs the same reducers the run used. */
export const schema = {
  items: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
  total: field<number>({ default: () => 0 }),
  approved: field<boolean>({ default: () => false }),
};

const PRICES: Record<string, number> = { tea: 4, cup: 9, pot: 30 };
// #endregion schema

// #region record
/** An order agent whose runs are recorded to files under `dir`. */
export function createOrders(dir: string, version: string) {
  const sessions = new LocalFileSessionStore({ dir: `${dir}/sessions` });
  const recorder = createRecorder(new LocalFileTraceStore({ dir: `${dir}/traces` }), {
    // Keep the path of every session. Keep the state as well for sessions marked for debugging.
    level: (ctx) => (ctx.sessionId.startsWith('debug-') ? 'record' : 'trace'),
    // The version of your code. Playback warns when it differs.
    version,
    onError: (error, info) => console.warn(`recording failed (${info.kind})`, error),
  });

  const harness = createHarness()(schema)
    .store({ session: sessions })
    .loop((l) =>
      l
        .start()
        .step('price', { run: (state) => ({ total: state.items.reduce((sum, item) => sum + (PRICES[item] ?? 0), 0) }) })
        .step('discount', { run: (state) => ({ total: state.total > 40 ? state.total - 50 : state.total }) })
        .step('confirm', {
          run: async (state, ctx) => ({ approved: (await ctx.interrupt(`Charge ${state.total}?`, 'charge')) === true }),
          route: () => 'done',
        })
        .on('done')
        .end(),
    );

  // The recorder is the agent's observer: every run of the agent is recorded.
  const agent = createAgent('orders', harness, {}, { observer: recorder });
  return { agent, recorder };
}
// #endregion record

// #region playback
/** Loads a recorded session. Works in any process that can read `dir`. */
export function loadOrderPlayback(dir: string, sessionId: string, version: string) {
  return loadPlayback({
    traceStore: new LocalFileTraceStore({ dir: `${dir}/traces` }),
    sessionStore: new LocalFileSessionStore({ dir: `${dir}/sessions` }),
    agentId: 'orders',
    sessionId,
    schema,
    version,
  });
}
// #endregion playback

// #region print
/** Every step of the session, with what it returned and the state it left. */
export function describe(playback: Playback): string[] {
  return playback.steps.map((step) => {
    const { after } = playback.stateAt(step.index);
    const state = after.known ? JSON.stringify(after.values) : `unknown (${after.reason})`;
    // A step that ran again has `attemptOf`: the index of its first attempt.
    const retry = step.attemptOf !== undefined ? `  retry of ${step.attemptOf}` : '';
    return `${step.index}  ${step.step.padEnd(9)} ${step.outcome.padEnd(10)} update=${JSON.stringify(step.update ?? null)}  state=${state}${retry}`;
  });
}
// #endregion print

// #region find
/** The first step after which `isWrong` is true: the step that broke the state. */
export function findFirstBadStep(playback: Playback, isWrong: (state: Record<string, unknown>) => boolean) {
  for (const step of playback.steps) {
    const { after } = playback.stateAt(step.index);
    if (after.known && isWrong(after.values)) return step;
  }
  return undefined;
}
// #endregion find

// #region trace-store
/** A trace store over your own storage needs two methods. This one keeps records in a Map. */
export class MapTraceStore implements TraceStore {
  private readonly records = new Map<string, TraceRecord[]>();

  /** Adds records in order. */
  async append(agentId: string, sessionId: string, records: readonly TraceRecord[]): Promise<void> {
    const key = `${agentId}\u0000${sessionId}`;
    this.records.set(key, [...(this.records.get(key) ?? []), ...structuredClone(records)]);
  }

  /** Every record of the session in the order it was added. Empty for an unknown session. */
  async load(agentId: string, sessionId: string): Promise<TraceRecord[]> {
    return structuredClone(this.records.get(`${agentId}\u0000${sessionId}`) ?? []);
  }
}
// #endregion trace-store
