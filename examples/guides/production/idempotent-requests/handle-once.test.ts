import { InMemorySessionStore } from '@noetaris/harness-store';
import { expect, test } from 'vitest';
import { saveOutput } from '../../../_shared/capture.ts';
import { createOrderAgent, handleDelivery } from './handle-once.ts';

test('a delivery that arrives twice is handled once', async () => {
  const counts = { runs: 0 };
  const agent = createOrderAgent(new InMemorySessionStore(), counts);
  const sent: string[] = [];
  const notify = async (text: string) => void sent.push(text);
  const lines: string[] = [];
  const deliver = async (id: string, event: string) => lines.push(`${id} (${event}): ${await handleDelivery(agent, { id, orderId: '7', event }, notify)}`);

  await deliver('d-1', 'paid');
  await deliver('d-1', 'paid'); // the sender repeats it
  await deliver('d-2', 'shipped');
  await deliver('d-1', 'paid'); // a late repeat, after another delivery
  lines.push(`agent runs: ${counts.runs}`, `notifications: ${JSON.stringify(sent)}`);

  expect(lines.slice(0, 4)).toEqual(['d-1 (paid): handled', 'd-1 (paid): duplicate', 'd-2 (shipped): handled', 'd-1 (paid): duplicate']);
  expect(counts.runs).toBe(2);
  expect(sent).toEqual(['1 event(s): paid', '2 event(s): paid, shipped']);
  saveOutput(import.meta.url, 'handle-once', lines.join('\n'));
});

test('without a request id every delivery is a new turn', async () => {
  const counts = { runs: 0 };
  const agent = createOrderAgent(new InMemorySessionStore(), counts);

  await agent.run({ events: ['paid'] }, { sessionId: 'order-7' });
  const second = await agent.run({ events: ['paid'] }, { sessionId: 'order-7' });

  expect(counts.runs).toBe(2);
  expect(second.state.summary).toBe('2 event(s): paid, paid');
});
