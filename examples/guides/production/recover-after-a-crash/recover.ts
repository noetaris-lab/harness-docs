// #region imports
import { SessionInFlightError, type Agent, type ErrorInfo } from '@noetaris/harness';
import type pg from 'pg';
// #endregion imports

// #region recover
/**
 * Continues one session if it was left unfinished. Returns what it did.
 * Safe to call for any session, from any process, as often as you like.
 */
export async function recoverSession(agent: Agent, sessionId: string): Promise<string> {
  const status = await agent.status(sessionId);

  // A checkpoint with no end after it: the run is still working, or its process died.
  const unfinished = status.phase === 'running';
  // A run that ended on an error nobody handled, or that was stopped.
  const interrupted = status.phase === 'paused' && status.pendingInterrupts.length === 0;
  // This process itself works on the session.
  if (status.phase === 'in-flight') return 'still owned by this process';
  if (!unfinished && !interrupted) return `nothing to do (${status.phase})`;

  // Continue it. An empty input adds nothing to the state.
  let outcome: Awaited<ReturnType<Agent['run']>>;
  try {
    outcome = await agent.run({}, { sessionId });
  } catch (error) {
    // This process started to work on the session after the status call. `agent.run` throws this error at once.
    if (error instanceof SessionInFlightError) return 'still owned by this process';
    throw error;
  }

  const error = outcome.signal === '$error' ? (outcome.state.$error as ErrorInfo | null) : null;
  // The owner is alive and still holds its claim. Leave the session alone.
  if (error?.name === 'SessionBusyError') return 'still owned by a live process';
  // Another process took the session while this one continued it. That is not a failure of the turn.
  if (error?.name === 'LeaseExpiredError') return 'taken over by another process';
  if (error) return `failed again: ${error.message}`;
  return `continued, ended with ${outcome.signal}`;
}
// #endregion recover

// #region find
/**
 * Finds sessions of an agent in PostgreSQL whose newest run is a checkpoint that is older
 * than `olderThanMs`. These are candidates for `recoverSession`.
 */
export async function findUnfinishedSessions(pool: pg.Pool, agentId: string, olderThanMs: number): Promise<string[]> {
  const result = await pool.query<{ session_id: string }>(
    `select session_id
       from (
         select distinct on (session_id) session_id, run
           from session_runs
          where agent_id = $1
          order by session_id, version desc
       ) newest
      where newest.run::json->>'phase' = 'running'
        and (newest.run::json->>'settledAt')::timestamptz < now() - ($2 || ' milliseconds')::interval
      order by session_id`,
    [agentId, String(olderThanMs)],
  );
  return result.rows.map((row) => row.session_id);
}
// #endregion find
