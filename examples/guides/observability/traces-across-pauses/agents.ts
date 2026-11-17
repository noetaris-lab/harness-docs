// #region writer
import { createAgent, createHarness, field, type Observer, type SessionStore } from '@noetaris/harness';
import { createOtelObserver } from '@noetaris/harness-otel';
import { genai } from '@noetaris/harness-otel-genai';
import { propagation, ROOT_CONTEXT, type Tracer } from '@opentelemetry/api';

/** Writes a draft, then waits for a person to approve it. */
export function createWriter(store: SessionStore) {
  const harness = createHarness()({
    topic: field<string>({ default: () => '' }),
    draft: field<string>({ default: () => '' }),
    approved: field<boolean>({ default: () => false }),
  })
    .store({ session: store })
    .loop((l) =>
      l
        .start()
        .step('draft', { run: (state) => ({ draft: `A text about ${state.topic}.` }) })
        .step('approve', {
          run: async (_state, ctx) => ({ approved: (await ctx.interrupt('Publish this draft?', 'publish')) === true }),
          route: () => 'done',
        })
        .on('done')
        .end(),
    );
  return createAgent('writer', harness, {});
}
// #endregion writer

// #region sub-agent
/** An agent whose step calls another agent. */
export function createEditor(researcher: ReturnType<typeof createResearcher>, observer: Observer) {
  const harness = createHarness()({
    topic: field<string>({ default: () => '' }),
    facts: field<string>({ default: () => '' }),
  }).loop((l) =>
    l
      .start()
      .step('research', {
        run: async (state, ctx) => {
          // The sub agent's run gets the same observer, and the id of the run that calls it.
          const outcome = await researcher.run({ topic: state.topic }, { observer, parentRunId: ctx.runId });
          return { facts: String(outcome.state.facts) };
        },
        route: () => 'done',
      })
      .on('done')
      .end(),
  );
  return createAgent('editor', harness, {});
}

/** The sub agent. */
export function createResearcher() {
  const harness = createHarness()({
    topic: field<string>({ default: () => '' }),
    facts: field<string>({ default: () => '' }),
  }).loop((l) =>
    l
      .start()
      .step('search', { run: (state) => ({ facts: `Three facts about ${state.topic}.` }), route: () => 'done' })
      .on('done')
      .end(),
  );
  return createAgent('researcher', harness, {});
}
// #endregion sub-agent

// #region one-trace
/**
 * Resumes a paused session so that the new run joins the trace of the paused one.
 * The observer is built for this one resume. Do not use it for other runs.
 */
export async function resumeInSameTrace(
  agent: ReturnType<typeof createWriter>,
  store: SessionStore,
  tracer: Tracer,
  sessionId: string,
  interruptId: string,
  answer: unknown,
) {
  // The paused run's record holds where its root span was.
  const paused = await store.load(agent.id, sessionId);
  const parentContext = propagation.extract(ROOT_CONTEXT, paused?.carrier ?? {});

  return agent.resume(answer, sessionId, interruptId, {
    observer: createOtelObserver(tracer, { parentContext, extensions: [genai()] }),
  });
}
// #endregion one-trace
