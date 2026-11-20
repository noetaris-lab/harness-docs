// #region agent
import { createAgent, createHarness, field } from '@noetaris/harness';
import { createRecorder, InMemoryTraceStore, loadPlayback } from '@noetaris/harness-recorder';
import { InMemorySessionStore } from '@noetaris/harness-store';

/** The state fields. Playback needs the same object, for its reducers. */
const schema = {
  notes: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
  approved: field<boolean>({ default: () => false }),
};

const sessions = new InMemorySessionStore();
const traces = new InMemoryTraceStore();

const harness = createHarness()(schema)
  .store({ session: sessions })
  .loop((l) =>
    l
      .start()
      .step('collect', { run: () => ({ notes: ['collected 3 items'] }) })
      .step('approve', {
        run: async (_state, ctx) => ({ approved: (await ctx.interrupt('Publish?', 'publish')) === true }),
      })
      .step('publish', {
        run: (state) => ({ notes: [state.approved ? 'published' : 'kept private'] }),
        route: () => 'done',
      })
      .on('done')
      .end(),
  );
// #endregion agent

// #region record
/** Runs one session, with a pause, and records it at the given level. */
async function record(sessionId: string, level: 'trace' | 'record'): Promise<void> {
  const recorder = createRecorder(traces, { level, version: 'v1' });
  const agent = createAgent('publisher', harness, {}, { observer: recorder });

  await agent.run({}, { sessionId });
  await agent.resume(true, sessionId, 'publish');
  // The recorder writes in the background. Wait before reading.
  await recorder.flush();
}
// #endregion record

// #region playback
/** Plays a recorded session back. Nothing runs: the state is rebuilt from the records. */
async function play(sessionId: string, agentId = 'publisher'): Promise<void> {
  const playback = await loadPlayback({
    traceStore: traces,
    sessionStore: sessions,
    agentId,
    sessionId,
    schema,
    version: 'v1',
  });

  console.log(`  ${playback.runs.length} runs, ${playback.steps.length} step attempts`);
  for (const step of playback.steps) {
    const { after } = playback.stateAt(step.index);
    const state = after.known ? JSON.stringify(after.values) : `unknown (${after.reason})`;
    const again = step.attemptOf !== undefined ? `, again after #${step.attemptOf}` : '';
    console.log(`  #${step.index} ${step.step.padEnd(8)} ${`${step.outcome}${again}`.padEnd(22)} state after: ${state}`);
  }
  console.log(`  warnings: ${playback.warnings.map((warning) => warning.kind).join(', ') || 'none'}`);
}
// #endregion playback

// #region stopped
let fetchCalls = 0;
const fetcher = createHarness()(schema)
  .store({ session: sessions })
  .loop((l) =>
    l
      .start()
      .step('fetch', {
        run: async (_state, ctx) => {
          // The first call waits until the run is stopped. Later calls finish at once.
          if (fetchCalls++ === 0) {
            await new Promise((_done, fail) => ctx.signal.addEventListener('abort', () => fail(ctx.signal.reason)));
          }
          return { notes: ['fetched'] };
        },
        route: () => 'done',
      })
      .on('done')
      .end(),
  );

/** Stops the first run in the middle of its step. The next run of the session runs the step again. */
async function recordStopped(sessionId: string): Promise<void> {
  const recorder = createRecorder(traces, { level: 'record', version: 'v1' });
  const agent = createAgent('fetcher', fetcher, {}, { observer: recorder });

  const first = agent.run({}, { sessionId });
  setTimeout(() => first.stop(), 20);
  await first;
  await agent.run({}, { sessionId });
  await recorder.flush();
}
// #endregion stopped

// #region main
export async function main(): Promise<void> {
  await record('recorded', 'record');
  console.log("level 'record':");
  await play('recorded');

  await record('traced', 'trace');
  console.log("level 'trace':");
  await play('traced');

  await recordStopped('stopped');
  console.log('a stopped step:');
  await play('stopped', 'fetcher');
}
// #endregion main
