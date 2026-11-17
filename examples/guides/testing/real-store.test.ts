import { randomUUID } from 'node:crypto';
import { MockOllama } from '@noetaris/harness-ollama';
import { expect, test } from 'vitest';
import { migrate, openStore } from '../persistence/postgres/store.ts';
import { createTriageAgent } from './triage.ts';

const noMail = async () => {};

// #region real-store
// A test with a real database. It runs only when the address is set:
//   PG_URL=postgres://user:password@localhost:5432/agent pnpm test
const url = process.env.PG_URL;

test.skipIf(!url)('a paused session is still there for another store object', async () => {
  await migrate(url!);
  const sessionId = `ticket-${randomUUID()}`;
  const model = new MockOllama([{ text: 'refund', toolCalls: [], stopReason: 'end', usage: { inputTokens: 10, outputTokens: 5 } }]);

  const first = openStore(url!);
  const paused = await createTriageAgent(model, noMail, first.store).run({ email: 'an@example.com', message: 'Money back, please.' }, { sessionId });
  expect(paused.signal).toBe('$interrupt');
  await first.close();

  // A new store object with its own connections, as another process would have.
  const second = openStore(url!);
  const done = await createTriageAgent(model, noMail, second.store).resume(true, sessionId, 'refund');
  expect(done.signal).toBe('done');
  await second.close();
});
// #endregion real-store
