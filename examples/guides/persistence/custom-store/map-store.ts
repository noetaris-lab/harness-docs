// #region imports
import { randomUUID } from 'node:crypto';
import type { ClaimOptions, Lease, SaveOptions, SessionStore, StoredRun } from '@noetaris/harness';
// #endregion imports

// #region errors
/** A save came with a version the store did not expect. The harness knows this error by its name. */
export class ConcurrentModificationError extends Error {
  constructor(sessionId: string, got: number, expected: number) {
    super(`session "${sessionId}": cannot save version ${got}, expected ${expected}`);
    this.name = 'ConcurrentModificationError';
  }
}

/** A fenced save came from a caller that no longer holds the claim. Also known by its name. */
export class LeaseLostError extends Error {
  constructor(sessionId: string) {
    super(`session "${sessionId}": the claim belongs to another instance`);
    this.name = 'LeaseLostError';
  }
}
// #endregion errors

// #region shell
/**
 * A complete session store on top of two Maps. Replace the Maps with your storage, and keep
 * each method's rule. Where a comment says "in one step", your storage must do it atomically.
 */
export class MapSessionStore implements SessionStore {
  /** Every saved run of every session, oldest first. */
  private readonly runs = new Map<string, StoredRun[]>();
  private readonly claims = new Map<string, { token: string; expiresAt: number; instanceId?: string }>();

  private key(agentId: string, sessionId: string): string {
    return `${agentId}\u0000${sessionId}`;
  }

  // The methods of the next sections go here.
  // #endregion shell

  // #region required
  /** The newest run of a session, or null when the session does not exist. */
  async load(agentId: string, sessionId: string): Promise<StoredRun | null> {
    // Return a copy. The caller must not be able to change what is stored.
    return structuredClone(this.runs.get(this.key(agentId, sessionId))?.at(-1) ?? null);
  }

  /**
   * Adds a run. In one step: check the claim (when the caller holds one), check the version,
   * write.
   */
  async save(agentId: string, sessionId: string, run: StoredRun, options?: SaveOptions): Promise<void> {
    const key = this.key(agentId, sessionId);

    // Fencing comes first: a caller that lost its claim must not write, whatever the version.
    if (options?.lease !== undefined && this.claims.get(key)?.token !== options.lease.token) {
      throw new LeaseLostError(sessionId);
    }

    // The version check: a new session starts at 0, and each save is one higher than the last.
    const history = this.runs.get(key) ?? [];
    const expected = history.length === 0 ? 0 : history.at(-1)!.version + 1;
    if (run.version !== expected) throw new ConcurrentModificationError(sessionId, run.version, expected);

    this.runs.set(key, [...history, structuredClone(run)]);
  }
  // #endregion required

  // #region history
  /** Every saved run of a session, oldest first. An unknown session has an empty history. */
  async loadHistory(agentId: string, sessionId: string): Promise<StoredRun[]> {
    return structuredClone(this.runs.get(this.key(agentId, sessionId)) ?? []);
  }

  /** The newest run that belongs to a request, or null. Used for repeated requests. */
  async findRequest(agentId: string, sessionId: string, requestId: string): Promise<StoredRun | null> {
    const history = this.runs.get(this.key(agentId, sessionId)) ?? [];
    return structuredClone(history.findLast((run) => run.requestId === requestId) ?? null);
  }
  // #endregion history

  // #region claims
  /** Gives the session to the caller. Returns null while another caller's claim is alive. */
  async claim(agentId: string, sessionId: string, options: ClaimOptions): Promise<Lease | null> {
    const key = this.key(agentId, sessionId);
    const current = this.claims.get(key);
    // In one step: read the claim and write the new one. An expired claim counts as free.
    if (current !== undefined && current.expiresAt > Date.now()) return null;

    // `instanceId` is the name of the agent that asks. Keep it, so an operator can see who holds the session.
    const claim = { token: randomUUID(), expiresAt: Date.now() + options.ttlMs, instanceId: options.instanceId };
    this.claims.set(key, claim);
    return { agentId, sessionId, expiresAt: claim.expiresAt, token: claim.token, instanceId: claim.instanceId };
  }

  /** Optional. How long the current claim still lives, in milliseconds. Null when the session is free. */
  async claimExpiresIn(agentId: string, sessionId: string): Promise<number | null> {
    const claim = this.claims.get(this.key(agentId, sessionId));
    if (claim === undefined || claim.expiresAt <= Date.now()) return null;
    return claim.expiresAt - Date.now();
  }

  /** Moves the end of the caller's claim. Fails when the claim is no longer the caller's. */
  async extendClaim(lease: Lease, options: ClaimOptions): Promise<Lease> {
    const claim = this.claims.get(this.key(lease.agentId, lease.sessionId));
    if (claim === undefined || claim.token !== lease.token) throw new LeaseLostError(lease.sessionId);
    claim.expiresAt = Date.now() + options.ttlMs;
    return { ...lease, expiresAt: claim.expiresAt };
  }

  /** Gives the session back. Must not throw, and must not remove another caller's claim. */
  async release(lease: Lease): Promise<void> {
    const key = this.key(lease.agentId, lease.sessionId);
    if (this.claims.get(key)?.token === lease.token) this.claims.delete(key);
  }
  // #endregion claims
}
