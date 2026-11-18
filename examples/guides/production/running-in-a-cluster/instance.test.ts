import { expect, test } from 'vitest';
import { say, scripted } from '../../../_shared/scripted.ts';
import { ClaimingMemoryStore } from '../../persistence/custom-store/claiming-store.ts';
import { MapSessionStore } from '../../persistence/custom-store/map-store.ts';
import { createInstanceAgent, handleMessage } from './instance.ts';

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const slowModel = () => scripted([say('We open at nine.')], { latencyMs: 150 });

test('a session that another instance works on is busy, and the repeat returns the result', async () => {
  const store = new ClaimingMemoryStore();
  const a = createInstanceAgent(slowModel(), store, { instanceId: 'instance-a' });
  const b = createInstanceAgent(slowModel(), store, { instanceId: 'instance-b' });
  const request = { sessionId: 's1', requestId: 'msg-1', text: 'When do you open?' };

  const first = handleMessage(a, request);
  await wait(30);
  // The same request is delivered to the other instance while the first one works.
  expect(await handleMessage(b, request)).toEqual({ status: 409, body: 'the session is busy, try again later' });
  expect(await first).toEqual({ status: 200, body: 'We open at nine.' });

  // The repeat does not run the turn again: it returns the result of the first instance.
  expect(await handleMessage(b, request)).toEqual({ status: 200, body: 'We open at nine.' });
  const stored = await store.load('support', 's1');
  expect(stored?.metadata?.instanceId).toBe('instance-a');
  expect(stored?.finalState.messages).toHaveLength(2);
});

test('with a store that can tell, a busy answer says when to try again', async () => {
  const store = new MapSessionStore();
  const a = createInstanceAgent(slowModel(), store, { instanceId: 'instance-a' });
  const b = createInstanceAgent(slowModel(), store, { instanceId: 'instance-b' });

  const first = handleMessage(a, { sessionId: 's4', requestId: 'msg-1', text: 'When do you open?' });
  await wait(30);
  // The claim lives 30 seconds by default, so the answer is "in 30 seconds at most".
  expect(await handleMessage(b, { sessionId: 's4', requestId: 'msg-2', text: 'Hello?' })).toEqual({
    status: 409,
    body: 'the session is busy, try again later',
    retryAfterSeconds: 30,
  });
  await first;
});

test('a second request on the instance that already runs the session is busy too', async () => {
  const agent = createInstanceAgent(slowModel(), new ClaimingMemoryStore(), { instanceId: 'instance-a' });

  const first = handleMessage(agent, { sessionId: 's2', requestId: 'msg-1', text: 'When do you open?' });
  await wait(30);
  const second = await handleMessage(agent, { sessionId: 's2', requestId: 'msg-2', text: 'Hello?' });

  expect(second.status).toBe(409);
  expect((await first).status).toBe(200);
});

test('a step that is longer than the claim keeps the session with keepAlive', async () => {
  const previous = process.env.HARNESS_CLAIM_TTL_MS;
  process.env.HARNESS_CLAIM_TTL_MS = '60';
  try {
    const store = new ClaimingMemoryStore();
    // The model takes 150 ms, the claim lives 60 ms, and the step renews it every 20 ms.
    const a = createInstanceAgent(slowModel(), store, { instanceId: 'instance-a', keepAliveMs: 20 });
    const b = createInstanceAgent(slowModel(), store, { instanceId: 'instance-b', keepAliveMs: 20 });

    const first = handleMessage(a, { sessionId: 's3', requestId: 'msg-1', text: 'When do you open?' });
    await wait(100);
    // Without the renewal the claim would have run out, and this instance would take the session.
    expect((await handleMessage(b, { sessionId: 's3', requestId: 'msg-2', text: 'Hello?' })).status).toBe(409);
    expect(await first).toEqual({ status: 200, body: 'We open at nine.' });
  } finally {
    if (previous === undefined) delete process.env.HARNESS_CLAIM_TTL_MS;
    else process.env.HARNESS_CLAIM_TTL_MS = previous;
  }
});
