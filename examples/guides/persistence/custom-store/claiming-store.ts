import { randomUUID } from 'node:crypto';
import type { ClaimOptions, Lease, SaveOptions, SessionStore, StoredRun } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';

// #region errors
/** The store tells the harness about a lost claim with an error of exactly this name. */
export class LeaseLostError extends Error {
  constructor(sessionId: string) {
    super(`the claim on session "${sessionId}" belongs to another instance`);
    this.name = 'LeaseLostError';
  }
}
// #endregion errors

/**
 * A session store in memory with claims and fencing, for samples and tests.
 * It keeps the runs in an `InMemorySessionStore` and adds a table of claims.
 */
export class ClaimingMemoryStore implements SessionStore {
  private readonly runs = new InMemorySessionStore();
  /** One claim per session: who holds it, until when. */
  private readonly claims = new Map<string, { token: string; expiresAt: number }>();

  load(agentId: string, sessionId: string): Promise<StoredRun | null> {
    return this.runs.load(agentId, sessionId);
  }

  loadHistory(agentId: string, sessionId: string): Promise<StoredRun[]> {
    return this.runs.loadHistory(agentId, sessionId);
  }

  findRequest(agentId: string, sessionId: string, requestId: string): Promise<StoredRun | null> {
    return this.runs.findRequest(agentId, sessionId, requestId);
  }

  // #region claim
  /** Gives the session to the caller, unless another caller holds a claim that is still alive. */
  async claim(agentId: string, sessionId: string, options: ClaimOptions): Promise<Lease | null> {
    const key = `${agentId}/${sessionId}`;
    const current = this.claims.get(key);
    if (current !== undefined && current.expiresAt > Date.now()) return null;

    const claim = { token: randomUUID(), expiresAt: Date.now() + options.ttlMs };
    this.claims.set(key, claim);
    return { agentId, sessionId, token: claim.token, expiresAt: claim.expiresAt };
  }

  /** Moves the end of a claim further away. Fails when the claim is no longer the caller's. */
  async extendClaim(lease: Lease, options: ClaimOptions): Promise<Lease> {
    const claim = this.claims.get(`${lease.agentId}/${lease.sessionId}`);
    if (claim === undefined || claim.token !== lease.token) throw new LeaseLostError(lease.sessionId);
    claim.expiresAt = Date.now() + options.ttlMs;
    return { ...lease, expiresAt: claim.expiresAt };
  }

  /** Gives the session back. A claim that already belongs to someone else is left alone. */
  async release(lease: Lease): Promise<void> {
    const key = `${lease.agentId}/${lease.sessionId}`;
    if (this.claims.get(key)?.token === lease.token) this.claims.delete(key);
  }
  // #endregion claim

  // #region save
  /**
   * Saves a run. When the caller holds a lease, the save is fenced: it is refused unless the
   * session's claim is still that lease. The check comes before the version check.
   */
  async save(agentId: string, sessionId: string, run: StoredRun, options?: SaveOptions): Promise<void> {
    if (options?.lease !== undefined) {
      const claim = this.claims.get(`${agentId}/${sessionId}`);
      if (claim === undefined || claim.token !== options.lease.token) throw new LeaseLostError(sessionId);
    }
    // The inner store checks the version: it throws ConcurrentModificationError on a conflict.
    await this.runs.save(agentId, sessionId, run);
  }
  // #endregion save
}
