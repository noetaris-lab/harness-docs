// #region call
import { createAgent, createHarness, field, required, type Agent, type Observer, type SessionStore } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';

/** The part of a step's ctx that a call to a sub agent needs. */
interface CallerCtx {
  runId: string;
  signal: AbortSignal;
  interrupt(prompt: unknown, id?: string): Promise<unknown>;
}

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

    // An earlier call has not settled yet, for example when the caller was stopped and
    // resumed at once. `run` and `resume` would throw `SessionInFlightError` now.
    if (status.phase === 'in-flight') {
      throw new Error(`sub agent session ${sessionId} is still running`);
    }

    let outcome;
    if (status.phase === 'paused' && status.pendingInterrupts.length > 0) {
      // It waits for an answer. Ask through the caller: the first time this pauses the caller,
      // after the caller is resumed it returns the answer.
      const pending = status.pendingInterrupts[0]!;
      const answer = await ctx.interrupt(pending.prompt, `${sessionId}:${pending.interruptId}`);
      outcome = await agent.resume(answer, sessionId, pending.interruptId, {
        parentRunId: ctx.runId,
        signal: ctx.signal,
      });
    } else {
      // Not started yet, or stopped half-way: run it.
      outcome = await agent.run(status.phase === 'fresh' ? input : {}, {
        sessionId,
        parentRunId: ctx.runId,
        signal: ctx.signal,
      });
    }
    if (outcome.signal === '$error') throw outcome.state.$error;
    if (outcome.signal === null) throw new Error(`sub agent ${agent.id} was stopped`);
  }
}
// #endregion call

// #region shared
/** One store for both agents. The calling step reads the sub agent's result from it. */
const store = new InMemorySessionStore();
/** What ran, in order. */
export const log: string[] = [];
// #endregion shared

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
  // How many calls to the researcher this session has finished. It names the next call.
  researchCalls: field<number>({ default: () => 0 }),
})
  .provide('researcher', required())
  .store({ session: store })
  .loop((l) =>
    l
      .start()
      .step('research', {
        run: async (state, ctx) => {
          log.push('writer started the step research');
          // The same id in every attempt of this call: a paused attempt does not change the state.
          // A new id for the next call: the counter goes up only when the step returns.
          const call = state.researchCalls + 1;
          const subSessionId = `${ctx.sessionId}:research-${call}`;
          const result = await callSubAgent(ctx.researcher, store, subSessionId, { topic: state.topic }, ctx);
          return { draft: `Draft based on ${result.findings}`, researchCalls: call };
        },
        route: () => 'done',
      })
      .on('done')
      .end(),
  );
// #endregion writer

// #region run
const writer = createAgent('writer', writerHarness, { researcher }, { observer: lineage });

/** The open question of a paused session, read from its status. */
async function openQuestion(sessionId: string) {
  const status = await writer.status(sessionId);
  if (status.phase !== 'paused') throw new Error('expected a paused session');
  const pending = status.pendingInterrupts[0]!;
  return { interruptId: pending.interruptId, prompt: pending.prompt as { question: string } };
}

export async function main(): Promise<void> {
  const paused = await writer.run({ topic: 'tide pools' }, { sessionId: 'article-1' });
  const open = await openQuestion('article-1');
  console.log(`the writer paused: signal ${paused.signal}`);
  console.log(`  question: ${open.prompt.question}`);
  console.log(`  id: ${open.interruptId}`);

  const done = await writer.resume(true, 'article-1', open.interruptId);
  console.log(`the writer ended: signal ${done.signal}, draft "${done.state.draft}"`);
  console.log('what ran:');
  for (const line of log) console.log(`  ${line}`);
}
// #endregion run

// #region second-turn
/** A second turn on the same session, with a new topic. It is a new call, so it gets a new sub session. */
export async function secondTurn(): Promise<void> {
  await writer.run({ topic: 'kelp forests' }, { sessionId: 'article-1' });
  const open = await openQuestion('article-1');
  console.log(`turn 2 paused, id: ${open.interruptId}`);

  const done = await writer.resume(false, 'article-1', open.interruptId);
  console.log(`turn 2 ended: signal ${done.signal}, draft "${done.state.draft}"`);
  console.log(`the researcher's last search: ${log.findLast((line) => line.startsWith('researcher searched'))}`);
}
// #endregion second-turn
