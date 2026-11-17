// #region imports
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createAgent, createHarness, field, type SessionStore } from '@noetaris/harness';
import { InMemorySessionStore, LocalFileSessionStore } from '@noetaris/harness-store';
// #endregion imports

// #region agent
/** A counter that remembers its value in a session. */
export function createCounter(store: SessionStore) {
  const harness = createHarness()({
    count: field<number>({ default: () => 0, reduce: (current, add) => current + add }),
  })
    // The harness saves and loads sessions with this store.
    .store({ session: store })
    .loop((l) => l.start().step('count', { run: () => ({}), route: () => 'done' }).on('done').end());
  return createAgent('counter', harness, {});
}
// #endregion agent

// #region memory
/** In memory: sessions live as long as the store object. */
export async function inMemory(): Promise<void> {
  const store = new InMemorySessionStore();
  const counter = createCounter(store);

  await counter.run({ count: 2 }, { sessionId: 'a' });
  const second = await counter.run({ count: 3 }, { sessionId: 'a' });
  console.log(`same store object:   count ${second.state.count}`);

  // A new store object is empty, as after a restart of the program.
  const afterRestart = await createCounter(new InMemorySessionStore()).run({ count: 1 }, { sessionId: 'a' });
  console.log(`a new store object:  count ${afterRestart.state.count}`);
}
// #endregion memory

// #region files
/** In local files: sessions survive a restart of the program. */
export async function localFiles(dir: string): Promise<void> {
  await createCounter(new LocalFileSessionStore({ dir })).run({ count: 2 }, { sessionId: 'a' });
  // A new store object on the same folder, as after a restart.
  const second = await createCounter(new LocalFileSessionStore({ dir })).run({ count: 3 }, { sessionId: 'a' });
  console.log(`a new store object:  count ${second.state.count}`);

  // One folder for each agent, one file for each session, one line for each saved run.
  const file = join(dir, 'counter', 'a.jsonl');
  console.log(`files: ${readdirSync(dir).join(', ')}/${readdirSync(join(dir, 'counter')).join(', ')}`);
  console.log(`lines in a.jsonl: ${readFileSync(file, 'utf8').trim().split('\n').length}`);
}
// #endregion files
