// #region agent
import { createAgent, createHarness, field, type SessionStore } from '@noetaris/harness';
import { openStore } from './store.ts';

/** Keeps the notes a user sends. */
export function createNotes(store: SessionStore) {
  const harness = createHarness()({
    notes: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
  })
    .store({ session: store })
    .loop((l) => l.start().step('keep', { run: () => ({}), route: () => 'done' }).on('done').end());
  return createAgent('notes', harness, {});
}
// #endregion agent

// #region clean
/** Text from outside goes into the state here, so it is cleaned here. */
export function addNote(agent: ReturnType<typeof createNotes>, sessionId: string, text: string) {
  // A lone surrogate becomes U+FFFD. Valid pairs, such as emoji, stay as they are.
  return agent.run({ notes: [text.toWellFormed()] }, { sessionId, events });
}

const events = {
  onStoreError: (error: unknown, phase: string) => console.log(`onStoreError (${phase}): ${(error as Error).message}`),
};
// #endregion clean

// #region demo
export async function demo(url: string, sessionId: string): Promise<void> {
  const { store, close } = openStore(url);
  const agent = createNotes(store);
  // Text cut in the middle of an emoji keeps half of its UTF-16 pair: a lone surrogate.
  const cut = 'Hello 👋'.slice(0, -1);
  try {
    const raw = await agent.run({ notes: [cut] }, { sessionId, events });
    console.log(`as it came: ${raw.signal}, stored: ${(await store.load('notes', sessionId)) ? 'yes' : 'nothing'}`);

    const cleaned = await addNote(agent, sessionId, cut);
    const stored = await store.load('notes', sessionId);
    console.log(`cleaned: ${cleaned.signal}, stored: ${JSON.stringify(stored?.finalState.notes)}`);
  } finally {
    await close();
  }
}
// #endregion demo
