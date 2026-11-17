// #region imports
import { RedisSessionStore } from '@noetaris/harness-store-redis';
import { Redis } from 'ioredis';
import { createWorker } from '../postgres/store.ts';
// #endregion imports

// #region open
/** Opens the store on a Redis server. Call `close` when the program ends. */
export function openStore(url: string) {
  // The store uses a client that you create, and that you close.
  const client = new Redis(url);
  const store = new RedisSessionStore({ client, prefix: 'myapp' });
  return { store, client, close: () => client.quit() };
}
// #endregion open

// #region demo
export async function demo(url: string, sessionId: string): Promise<void> {
  const a = openStore(url);
  const b = openStore(url);
  try {
    const first = createWorker(a.store, 'worker-a').run({}, { sessionId });
    await new Promise((done) => setTimeout(done, 30));
    const busy = await createWorker(b.store, 'worker-b').run({}, { sessionId });
    console.log(`worker-b while worker-a works: ${busy.signal} (${(busy.state.$error as Error).name})`);

    console.log(`worker-a: ${(await first).signal}`);
    const second = await createWorker(b.store, 'worker-b').run({}, { sessionId });
    console.log(`worker-b afterwards: ${second.signal}, log ${JSON.stringify(second.state.log)}`);

    // One key for the newest run of the session. The claim key is gone after the runs.
    const keys = (await b.client.keys(`myapp:{job:${sessionId}}:*`)).map((key) => key.replace(sessionId, '<session>'));
    console.log(`keys: ${keys.sort().join(', ')}`);
    console.log(`history: ${'loadHistory' in b.store ? 'yes' : 'not supported'}`);
  } finally {
    await a.close();
    await b.close();
  }
}
// #endregion demo
