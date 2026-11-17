import { InMemorySessionStore, LocalFileSessionStore } from '@noetaris/harness-store';
import { PostgresSessionStore } from '@noetaris/harness-store-postgres';
import { RedisSessionStore } from '@noetaris/harness-store-redis';

/** The optional methods of a session store, and the feature each one gives. */
const FEATURES = {
  history: 'loadHistory',
  branch: 'branch',
  findRequest: 'findRequest',
  claims: 'claim',
} as const;

const STORES = {
  InMemorySessionStore,
  LocalFileSessionStore,
  PostgresSessionStore,
  RedisSessionStore,
};

// #region capabilities
/** Which optional features a store class has, read from the class itself. */
export function capabilitiesOf(store: { prototype: object }): Record<keyof typeof FEATURES, boolean> {
  const has = (method: string) => typeof (store.prototype as Record<string, unknown>)[method] === 'function';
  return {
    history: has(FEATURES.history),
    branch: has(FEATURES.branch),
    findRequest: has(FEATURES.findRequest),
    claims: has(FEATURES.claims),
  };
}
// #endregion capabilities

export function main(): void {
  console.log(`${'store'.padEnd(24)} history  branch  findRequest  claims`);
  for (const [name, store] of Object.entries(STORES)) {
    const c = capabilitiesOf(store);
    const cell = (value: boolean, width: number) => (value ? 'yes' : 'no').padEnd(width);
    console.log(`${name.padEnd(24)} ${cell(c.history, 8)} ${cell(c.branch, 7)} ${cell(c.findRequest, 12)} ${cell(c.claims, 6)}`);
  }
}
