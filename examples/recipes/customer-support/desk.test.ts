import { expect, test } from 'vitest';
import { saveOutput } from '../../_shared/capture.ts';
import { callTools, say, scripted } from '../../_shared/scripted.ts';
import { ClaimingMemoryStore } from '../../guides/persistence/custom-store/claiming-store.ts';
import { createDesk } from './desk.ts';
import { createFakeShop } from './shop.ts';
import { pickModel } from '../../_shared/pick-model.ts';

/** The model's side of a refund conversation: look up, ask for the refund, then tell the customer. */
const refundScript = (orderId: string, lastWords: string) => [
  callTools([{ name: 'find_order', input: { orderId }, id: `find-${orderId}` }]),
  callTools([{ name: 'refund_order', input: { orderId, reason: 'arrived broken' }, id: `refund-${orderId}` }]),
  say(lastWords),
];

test('a refund: the customer asks, staff approves, the customer gets the answer', async () => {
  const { shop, refunds } = createFakeShop();
  const desk = createDesk(scripted(refundScript('A-17', 'Your refund for the teapot is on its way.')), shop, new ClaimingMemoryStore());
  const lines: string[] = [];
  const show = (who: string, what: unknown) => lines.push(`${who.padEnd(9)} ${typeof what === 'string' ? what : JSON.stringify(what)}`);

  show('customer', 'My teapot (order A-17) arrived broken. I want my money back.');
  show('desk', await desk.customerSays('ticket-1', 'm1', 'My teapot (order A-17) arrived broken. I want my money back.'));
  show('customer', 'Hello? Any news?');
  show('desk', await desk.customerSays('ticket-1', 'm2', 'Hello? Any news?'));

  const open = await desk.openApprovals();
  show('staff', open);
  expect(refunds()).toEqual([]);
  show('staff', 'approve');
  show('desk', await desk.staffDecides('ticket-1', open[0]!.interruptId, true));
  show('shop', `refunded: ${refunds().join(', ')}`);

  expect(open).toEqual([{ ticketId: 'ticket-1', interruptId: 'refund-A-17', request: { kind: 'refund', orderId: 'A-17', reason: 'arrived broken' } }]);
  expect(refunds()).toEqual(['A-17']);
  expect(await desk.openApprovals()).toEqual([]);
  saveOutput(import.meta.url, 'refund', lines.join('\n'));
});

test('staff says no: nothing is refunded, and the model tells the customer', async () => {
  const { shop, refunds } = createFakeShop();
  const model = scripted(refundScript('A-17', 'I am sorry, we cannot refund this order.'));
  const desk = createDesk(model, shop, new ClaimingMemoryStore());

  await desk.customerSays('ticket-1', 'm1', 'Refund order A-17, please.');
  const reply = await desk.staffDecides('ticket-1', 'refund-A-17', false);

  expect(reply).toEqual({ status: 'answered', text: 'I am sorry, we cannot refund this order.' });
  expect(refunds()).toEqual([]);
  // The model was told why.
  expect(JSON.stringify(model.lastMessages)).toContain('did not approve');
});

test('a decision that comes twice is refused the second time', async () => {
  const { shop, refunds } = createFakeShop();
  const desk = createDesk(scripted(refundScript('A-17', 'Done.')), shop, new ClaimingMemoryStore());
  await desk.customerSays('ticket-1', 'm1', 'Refund order A-17, please.');

  await desk.staffDecides('ticket-1', 'refund-A-17', true);
  const second = await desk.staffDecides('ticket-1', 'refund-A-17', true);

  expect(second).toEqual({ status: 'failed', error: 'this request is not open' });
  expect(refunds()).toEqual(['A-17']);
});

test('two decisions at the same moment: one resumes the turn, the other is told to try again', async () => {
  const { shop, refunds } = createFakeShop();
  const desk = createDesk(scripted(refundScript('A-17', 'Done.'), { latencyMs: 30 }), shop, new ClaimingMemoryStore());
  await desk.customerSays('ticket-1', 'm1', 'Refund order A-17, please.');

  const replies = await Promise.all([desk.staffDecides('ticket-1', 'refund-A-17', true), desk.staffDecides('ticket-1', 'refund-A-17', true)]);
  const later = await desk.staffDecides('ticket-1', 'refund-A-17', true);

  expect(replies.map((reply) => reply.status).sort()).toEqual(['answered', 'try-again']);
  expect(later).toEqual({ status: 'failed', error: 'this request is not open' });
  expect(refunds()).toEqual(['A-17']);
});

test('a message that is delivered twice gets the same answer and runs once', async () => {
  const { shop } = createFakeShop();
  const model = scripted([callTools([{ name: 'find_order', input: { orderId: 'B-02' } }]), say('Your cups are on their way.'), say('never used')]);
  const desk = createDesk(model, shop, new ClaimingMemoryStore());

  const first = await desk.customerSays('ticket-2', 'm1', 'Where is order B-02?');
  const again = await desk.customerSays('ticket-2', 'm1', 'Where is order B-02?');

  expect(again).toEqual(first);
  expect(first).toEqual({ status: 'answered', text: 'Your cups are on their way.' });
});

test('the same message twice at the same moment on one desk: one runs, the other is told to try again', async () => {
  const { shop } = createFakeShop();
  const model = scripted([say('We open at nine.'), say('never used')], { latencyMs: 30 });
  const desk = createDesk(model, shop, new ClaimingMemoryStore());

  const replies = await Promise.all([desk.customerSays('ticket-7', 'm1', 'When do you open?'), desk.customerSays('ticket-7', 'm1', 'When do you open?')]);
  const later = await desk.customerSays('ticket-7', 'm1', 'When do you open?');

  expect(replies.map((reply) => reply.status).sort()).toEqual(['answered', 'try-again']);
  expect(later).toEqual({ status: 'answered', text: 'We open at nine.' });
});

test('many customers at once: each ticket is its own conversation', async () => {
  const { shop } = createFakeShop();
  const store = new ClaimingMemoryStore();
  // Every ticket gets its own scripted model here, so that the answers can be told apart.
  const ask = (n: number) =>
    createDesk(scripted([say(`Answer for customer ${n}.`)]), shop, store, `desk-${n % 2}`).customerSays(`ticket-${n}`, 'm1', `Question ${n}`);

  const replies = await Promise.all(Array.from({ length: 20 }, (_, n) => ask(n)));

  expect(replies.map((reply) => (reply.status === 'answered' ? reply.text : reply.status))).toEqual(
    Array.from({ length: 20 }, (_, n) => `Answer for customer ${n}.`),
  );
});

test('two instances on one ticket: the second is told to try again, and then gets the result', async () => {
  const { shop } = createFakeShop();
  const store = new ClaimingMemoryStore();
  const slow = createDesk(scripted([say('We open at nine.')], { latencyMs: 60 }), shop, store, 'desk-a');
  const other = createDesk(scripted([say('never used')]), shop, store, 'desk-b');

  const first = slow.customerSays('ticket-3', 'm1', 'When do you open?');
  await new Promise((done) => setTimeout(done, 15));
  const early = await other.customerSays('ticket-3', 'm1', 'When do you open?');
  await first;
  const late = await other.customerSays('ticket-3', 'm1', 'When do you open?');

  expect(early).toEqual({ status: 'try-again' });
  expect(late).toEqual({ status: 'answered', text: 'We open at nine.' });
});

test('a model that never stops asking for tools: the customer gets a failure, not an empty answer', async () => {
  const { shop } = createFakeShop();
  // The last response repeats, so the model asks for the same lookup in every round.
  const model = scripted([callTools([{ name: 'find_order', input: { orderId: 'B-02' } }])]);
  const desk = createDesk(model, shop, new ClaimingMemoryStore());

  const reply = await desk.customerSays('ticket-4', 'm1', 'Where is order B-02?');

  expect(reply).toEqual({ status: 'failed', error: 'the agent needed too many rounds' });
  // The turn is complete, so the same message id returns its stored reply.
  expect(await desk.customerSays('ticket-4', 'm1', 'Where is order B-02?')).toEqual(reply);
});

test('after a turn that gave up, the next message sends a conversation with an answer for every tool call', async () => {
  const { shop } = createFakeShop();
  const model = scripted([callTools([{ name: 'find_order', input: { orderId: 'B-02' } }])]);
  const desk = createDesk(model, shop, new ClaimingMemoryStore());
  await desk.customerSays('ticket-5', 'm1', 'Where is order B-02?');

  await desk.customerSays('ticket-5', 'm2', 'Hello?');

  // What the model got for the second message: no tool call is left without a tool message.
  const sent = model.lastMessages;
  const open = sent.filter((message, i) => message.role === 'assistant' && message.toolCalls !== undefined && sent[i + 1]?.role !== 'tool');
  expect(open).toEqual([]);
  // The last call of the first turn was answered by the step that gives up.
  expect(sent.filter((message) => message.role === 'tool' && message.content === 'Not run: too many rounds.')).toHaveLength(1);
});

test('a model call that is longer than the claim keeps the ticket, and the customer gets the answer', async () => {
  const previous = process.env.HARNESS_CLAIM_TTL_MS;
  process.env.HARNESS_CLAIM_TTL_MS = '60';
  try {
    const { shop } = createFakeShop();
    // The model takes 150 ms, the claim lives 60 ms, and `think` renews it every 20 ms.
    const desk = createDesk(scripted([say('We open at nine.')], { latencyMs: 150 }), shop, new ClaimingMemoryStore(), 'desk-1', 20);

    expect(await desk.customerSays('ticket-6', 'm1', 'When do you open?')).toEqual({ status: 'answered', text: 'We open at nine.' });
  } finally {
    if (previous === undefined) delete process.env.HARNESS_CLAIM_TTL_MS;
    else process.env.HARNESS_CLAIM_TTL_MS = previous;
  }
});

// A smoke test with a real model: HARNESS_PROVIDER=ollama HARNESS_MODEL=gemma4:e4b pnpm test
test.skipIf(!process.env.HARNESS_PROVIDER)(
  'with a real model: a question about an order is answered from the shop data',
  async () => {
    const { shop, refunds } = createFakeShop();
    const desk = createDesk(await pickModel(), shop, new ClaimingMemoryStore());

    const reply = await desk.customerSays('ticket-live', 'm1', 'What is the status of my order B-02?');

    expect(reply.status).toBe('answered');
    expect(reply.status === 'answered' && reply.text.toLowerCase()).toContain('ship');
    expect(refunds()).toEqual([]);
  },
  180_000,
);
