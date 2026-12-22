// #region setup
import type { Agent, ErrorInfo } from '@noetaris/harness';

/** Errors that say "not now", not "this failed". They are retried like the others, and reported as "the session is busy". */
const WAIT_AND_RETRY = new Set(['SessionBusyError', 'LeaseExpiredError']);
/** Errors that a retry cannot fix. */
const DO_NOT_RETRY = new Set(['SessionPendingInterruptError']);

export interface TurnRetryOptions {
  sessionId: string;
  /** The same id for every attempt. It makes the retries safe. */
  requestId: string;
  attempts?: number;
  delayMs?: number;
  onRetry?: (attempt: number, reason: string) => void;
}
// #endregion setup

// #region retry-turn
/**
 * Runs one turn, and tries again when it fails. Every attempt uses the same request id,
 * so the turn's input is merged once, and a turn that already finished is not run again.
 */
export async function runTurn(agent: Agent, input: Record<string, unknown>, options: TurnRetryOptions) {
  const { sessionId, requestId, attempts = 3, delayMs = 500, onRetry } = options;

  for (let attempt = 1; ; attempt += 1) {
    const outcome = await agent.run(input, { sessionId, requestId });
    if (outcome.signal !== '$error') return outcome;

    const error = outcome.state.$error as ErrorInfo | null;
    const name = error?.name ?? 'Error';
    if (DO_NOT_RETRY.has(name) || attempt >= attempts) return outcome;

    onRetry?.(attempt + 1, WAIT_AND_RETRY.has(name) ? 'the session is busy' : (error?.message ?? 'unknown error'));
    // Wait longer after each failure.
    await new Promise((done) => setTimeout(done, delayMs * 2 ** (attempt - 1)));
  }
}
// #endregion retry-turn
