// #region imports
import { createAgent, createHarness, field, required, SessionInFlightError, type SessionStore } from '@noetaris/harness';
import type { LLM, Message } from '@noetaris/harness-types';
// #endregion imports

interface Ctx {
  model: LLM;
}

export interface InstanceOptions {
  /** A name that is different for each process, for example the host name. */
  instanceId: string;
  /** How often a long step renews its claim, in milliseconds. */
  keepAliveMs?: number;
}

/** The agent of one instance of the service. Every instance uses the same store. */
export function createInstanceAgent(model: LLM, store: SessionStore, { instanceId, keepAliveMs = 10_000 }: InstanceOptions) {
  const harness = createHarness<Ctx>()({
    messages: field<Message[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
  })
    .provide('model', required())
    .store({ session: store })
    .loop((l) =>
      l
        .start()
        // #region keep-alive
        .step('answer', {
          run: async (state, ctx) => {
            // Renew the claim every `keepAliveMs` milliseconds while the model works.
            // Choose about a third of the claim TTL: 10 seconds for the default of 30.
            const stopKeepAlive = ctx.keepAlive({ every: keepAliveMs });
            try {
              const response = await ctx.model.invoke(state.messages, { signal: ctx.signal });
              return { messages: [{ role: 'assistant', content: response.text }] };
            } finally {
              // The step's work is over. Stop renewing.
              stopKeepAlive();
            }
          },
          route: () => 'answered',
        })
        // #endregion keep-alive
        .on('answered')
        .end(),
    );

  // #region agent-options
  // The fourth argument of `createAgent` holds the agent options.
  return createAgent(
    'support',
    harness,
    { model },
    {
      // Who runs a session. Saved with each run.
      instanceId,
      // Save the session after every finished step, not only at the end of a run.
      checkpoint: 'step',
    },
  );
  // #endregion agent-options
}

type InstanceAgent = ReturnType<typeof createInstanceAgent>;

// #region busy
/** Handles one message. A session that is busy gets "try again later", not a failure. */
export async function handleMessage(
  agent: InstanceAgent,
  request: { sessionId: string; requestId: string; text: string },
): Promise<{ status: number; body: string; retryAfterSeconds?: number }> {
  const busy = { status: 409, body: 'the session is busy, try again later' };

  let outcome: Awaited<ReturnType<InstanceAgent['run']>>;
  try {
    outcome = await agent.run(
      { messages: [{ role: 'user', content: request.text }] },
      { sessionId: request.sessionId, requestId: request.requestId },
    );
  } catch (error) {
    // This instance already runs the session. `agent.run` throws this error: it is not an outcome.
    if (error instanceof SessionInFlightError) return busy;
    throw error;
  }

  const error = outcome.signal === '$error' ? outcome.state.$error : null;
  // Another instance works on the session, or took it over from this one.
  if (error?.name === 'SessionBusyError' || error?.name === 'LeaseExpiredError') {
    // With a store that can tell, a busy session says how long its claim still lives, in milliseconds.
    const ms = error['retryAfter'];
    return typeof ms === 'number' ? { ...busy, retryAfterSeconds: Math.ceil(ms / 1000) } : busy;
  }
  if (error) return { status: 502, body: error.message };

  const last = (outcome.state.messages).at(-1);
  return { status: 200, body: String(last?.content ?? '') };
}
// #endregion busy
