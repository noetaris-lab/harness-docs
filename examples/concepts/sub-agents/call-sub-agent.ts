import { createAgent, createHarness, field, required, type Agent, type Observer, type SessionStore } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';

/** The part of a step's ctx that a call to a sub agent needs. */
interface CallerCtx {
  runId: string;
  signal: AbortSignal;
  interrupt(prompt: unknown, id?: string): Promise<unknown>;
}

// #region call
/**
 * Runs a sub agent from a step and returns its final state.
 *
 * Safe to call again when the step is replayed: a sub agent that finished is not run twice,
 * and a sub agent that waits for an answer gets the answer.
 */
export async function callSubAgent(
  agent: Agent,
  store: SessionStore,
  sessionId: string,
  input: Record<string, unknown>,
  ctx: CallerCtx,
): Promise<Record<string, unknown>> {
  for (;;) {
    const status = await agent.status(sessionId);

    // Finished, now or in an earlier attempt of the step: read the result from the store.
    if (status.phase === 'completed') {
      return (await store.load(agent.id, sessionId))!.finalState;
    }

    // It waits for an answer. Ask through the caller: the first time this pauses the caller,
    // after the caller is resumed it returns the answer.
    if (status.phase === 'paused' && status.pendingInterrupts.length > 0) {
      const pending = status.pendingInterrupts[0]!;
      const answer = await ctx.interrupt(pending.prompt, `${sessionId}:${pending.interruptId}`);
      await agent.resume(answer, sessionId, pending.interruptId, { parentRunId: ctx.runId });
      continue;
    }

    // Not started yet, or stopped half-way: run it.
    const outcome = await agent.run(status.phase === 'fresh' ? input : {}, {
      sessionId,
      parentRunId: ctx.runId,
      signal: ctx.signal,
    });
    if (outcome.signal === '$error') throw outcome.state.$error;
    if (outcome.signal === null) throw new Error(`sub agent ${agent.id} was stopped`);
  }
}
// #endregion call

const store = new InMemorySessionStore();
/** What ran, in order. */
export const log: string[] = [];

// #region lineage
/** Notes each run that starts. A sub agent's run knows the run that started it. */
const lineage: Observer = {
  onRunStart: (ctx) => log.push(`run of ${ctx.agentId} started${ctx.parentRunId ? ', its parent is a run of the writer' : ''}`),
};
// #endregion lineage

// #region researcher
/** The sub agent: it looks something up, and asks before it uses a paid source. */
const researcher = createAgent(
  'researcher',
  createHarness()({
    topic: field<string>({ default: () => '' }),
    findings: field<string>({ default: () => '' }),
  })
    .store({ session: store })
    .loop((l) =>
      l
        .start()
        .step('search', {
          run: async (state, ctx) => {
            const paid = await ctx.interrupt({ question: `Use the paid archive for "${state.topic}"?` }, 'paid');
            log.push(`researcher searched (${paid ? 'paid' : 'free'} sources)`);
            return { findings: `3 articles about ${state.topic}` };
          },
          route: () => 'done',
        })
        .on('done')
        .end(),
    ),
  {},
  { observer: lineage },
);
// #endregion researcher

// #region writer
interface Ctx {
  researcher: Agent;
}

/** The calling agent. Its step uses the sub agent like any other async function. */
const writerHarness = createHarness<Ctx>()({
  topic: field<string>({ default: () => '' }),
  draft: field<string>({ default: () => '' }),
})
  .provide('researcher', required())
  .store({ session: store })
  .loop((l) =>
    l
      .start()
      .step('research', {
        run: async (state, ctx) => {
          log.push('writer started the step research');
          // One sub session for each session of the caller, with a stable id.
          const result = await callSubAgent(ctx.researcher, store, `${ctx.sessionId}:research`, { topic: state.topic }, ctx);
          return { draft: `Draft based on ${result.findings}` };
        },
        route: () => 'done',
      })
      .on('done')
      .end(),
  );
// #endregion writer

// #region run
export async function main(): Promise<void> {
  const writer = createAgent('writer', writerHarness, { researcher }, { observer: lineage });

  const paused = await writer.run({ topic: 'tide pools' }, { sessionId: 'article-1' });
  const open = paused.state.$interrupt as { interruptId: string; prompt: { question: string } };
  console.log(`the writer paused: signal ${paused.signal}`);
  console.log(`  question: ${open.prompt.question}`);
  console.log(`  id: ${open.interruptId}`);

  const done = await writer.resume(true, 'article-1', open.interruptId);
  console.log(`the writer ended: signal ${done.signal}, draft "${done.state.draft}"`);
  console.log('what ran:');
  for (const line of log) console.log(`  ${line}`);
}
// #endregion run
