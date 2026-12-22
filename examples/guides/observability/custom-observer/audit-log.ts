// #region types
import type { Observer } from '@noetaris/harness';

export interface AuditRecord {
  at: string;
  sessionId: string;
  what: string;
  [key: string]: unknown;
}
// #endregion types

// #region observer
/** Writes one record for every run, step, question and tool call. `write` is your log. */
export function createAuditLog(write: (record: AuditRecord) => void, now: () => Date = () => new Date()): Observer {
  const record = (sessionId: string, what: string, more: Record<string, unknown> = {}) =>
    write({ at: now().toISOString(), sessionId, what, ...more });

  return {
    // A fork calls the run hooks once more for each branch, with `ctx.branchPath` set.
    // Without a branch path, it is the run itself.
    onRunStart: (ctx) => {
      if (ctx.branchPath === undefined) record(ctx.sessionId, 'run started', { agent: ctx.agentId });
    },

    // Called once for every step, whatever happened in it.
    onStepSettled: (ctx, event) =>
      record(ctx.sessionId, 'step', {
        step: ctx.stepName,
        outcome: event.outcome,
        ...(event.error ? { error: event.error.message } : {}),
      }),

    onInterrupt: (ctx, event) => record(ctx.sessionId, 'question asked', { question: event.prompt }),

    // Events from adapters, from runTool, and from your own ctx.emit calls.
    onEvent: (ctx, type, payload) => {
      if (type === 'tool.call') record(ctx.sessionId, 'tool called', { tool: (payload as { toolName: string }).toolName });
    },

    // Test for `error`, not for the signal: a route may return '$error' as an ordinary signal.
    onRunEnd: (ctx, event) => {
      if (ctx.branchPath !== undefined) return;
      record(ctx.sessionId, 'run ended', {
        signal: event.signal,
        ...(event.error !== undefined ? { error: String((event.error as Error).message ?? event.error) } : {}),
      });
    },
  };
}
// #endregion observer

// #region buffered
/**
 * Hooks are not awaited. An observer that must do slow work collects it, and you wait for
 * it yourself after the run.
 */
export function createBufferedSender(send: (batch: AuditRecord[]) => Promise<void>) {
  let buffer: AuditRecord[] = [];
  let sending: Promise<void> = Promise.resolve();

  return {
    observer: createAuditLog((record) => buffer.push(record)),
    /** Sends what was collected. Call it after a run, or on a timer. */
    flush(): Promise<void> {
      const batch = buffer;
      buffer = [];
      if (batch.length > 0) sending = sending.then(() => send(batch));
      return sending;
    },
  };
}
// #endregion buffered
