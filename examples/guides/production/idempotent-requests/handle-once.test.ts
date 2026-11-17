import { InMemorySessionStore } from '@noetaris/harness-store';
import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { ClaimingMemoryStore } from '../../persistence/custom-store/claiming-store.ts';
import { createOrderAgent, deliverFour, handleDelivery } from './handle-once.ts';

test('a delivery that arrives twice is handled once', async () => {
  const output = await captureOutput(() => deliverFour(new InMemorySessionStore()));

  expect(output.trim().split('\n')).toEqual([
    'd-1 (paid): handled',
    'd-1 (paid): duplicate',
    'd-2 (shipped): handled',
    'd-1 (paid): duplicate',
    'agent runs: 2',
    'notifications: ["1 event(s): paid","2 event(s): paid, shipped"]',
  ]);
  saveOutput(import.meta.url, 'handle-once', output);
});

test('a delivery that meets a busy session is not a duplicate: it must be sent again', async () => {
  const store = new ClaimingMemoryStore();
  const counts = { runs: 0 };
  const sent: string[] = [];
  const notify = async (text: string) => void sent.push(text);
  // Two agents on one store, as two processes would have.
  const first = createOrderAgent(store, counts);
  const second = createOrderAgent(store, counts);

  const results = await Promise.all([
    handleDelivery(first, { id: 'd-1', orderId: '7', event: 'paid' }, notify),
    // Another process: the claim on the session is taken.
    handleDelivery(second, { id: 'd-2', orderId: '7', event: 'shipped' }, notify),
    // The same process: the session is in flight.
    handleDelivery(first, { id: 'd-3', orderId: '7', event: 'delivered' }, notify),
  ]);

  expect(results).toEqual(['handled', 'retry-later', 'retry-later']);
  expect(sent).toEqual(['1 event(s): paid']);
  // The redelivery is handled, because the first try did not use up the request id.
  expect(await handleDelivery(second, { id: 'd-2', orderId: '7', event: 'shipped' }, notify)).toBe('handled');
  expect(sent).toEqual(['1 event(s): paid', '2 event(s): paid, shipped']);
});

test('without a request id every delivery is a new turn', async () => {
  const counts = { runs: 0 };
  const agent = createOrderAgent(new InMemorySessionStore(), counts);

  await agent.run({ events: ['paid'] }, { sessionId: 'order-7' });
  const second = await agent.run({ events: ['paid'] }, { sessionId: 'order-7' });

  expect(counts.runs).toBe(2);
  expect(second.state.summary).toBe('2 event(s): paid, paid');
});
