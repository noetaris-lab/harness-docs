// #region agent
import { createAgent, createHarness, field, SessionInFlightError, type SessionStore } from '@noetaris/harness';

/** An agent that turns an order event into a summary line. */
export function createOrderAgent(store: SessionStore, counts: { runs: number }) {
  const harness = createHarness()({
    events: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
    summary: field<string>({ default: () => '' }),
  })
    .store({ session: store })
    .loop((l) =>
      l
        .start()
        .step('summarise', {
          run: (state) => {
            counts.runs += 1;
            return { summary: `${state.events.length} event(s): ${state.events.join(', ')}` };
          },
          route: () => 'done',
        })
        .on('done')
        .end(),
    );
  return createAgent('orders', harness, {});
}

type OrderAgent = ReturnType<typeof createOrderAgent>;

export interface Delivery {
  /** The id the sender gives to this delivery. It stays the same when the delivery is repeated. */
  id: string;
  orderId: string;
  event: string;
}
// #endregion agent

// #region handle
/**
 * Handles one delivery. `notify` is the handler's own side effect, for example a mail.
 * A delivery that arrives a second time changes nothing and notifies nobody.
 */
export async function handleDelivery(agent: OrderAgent, delivery: Delivery, notify: (text: string) => Promise<void>) {
  let ran = false;
  let outcome: Awaited<ReturnType<OrderAgent['run']>>;

  try {
    outcome = await agent.run(
      { events: [delivery.event] },
      {
        // One session for each order. One request for each delivery.
        sessionId: `order-${delivery.orderId}`,
        requestId: delivery.id,
        // A run that really runs calls this hook. A repeat calls no hook at all.
        observer: { onRunStart: () => void (ran = true) },
      },
    );
  } catch (error) {
    // This process already works on the session. `agent.run` throws this error at once.
    if (error instanceof SessionInFlightError) return 'retry-later';
    throw error;
  }

  // Nothing ran, and there is an error: the session is busy in another process, waits for an
  // answer, or could not be loaded. This delivery was not handled. The sender must send it again.
  if (!ran && outcome.signal === '$error') return 'retry-later';
  // Nothing ran, and there is no error: the session has handled this request before.
  // Do not repeat your own effect either.
  if (!ran) return 'duplicate';
  if (outcome.signal !== 'done') return 'failed';

  await notify(String(outcome.state.summary));
  return 'handled';
}
// #endregion handle

// #region deliveries
/** Four deliveries for one order. The first one arrives three times. */
export async function deliverFour(store: SessionStore): Promise<void> {
  const counts = { runs: 0 };
  const agent = createOrderAgent(store, counts);
  const sent: string[] = [];
  const notify = async (text: string) => void sent.push(text);
  const deliver = async (id: string, event: string) =>
    console.log(`${id} (${event}): ${await handleDelivery(agent, { id, orderId: '7', event }, notify)}`);

  await deliver('d-1', 'paid');
  await deliver('d-1', 'paid'); // the sender repeats it
  await deliver('d-2', 'shipped');
  await deliver('d-1', 'paid'); // a late repeat, after another delivery

  console.log(`agent runs: ${counts.runs}`);
  console.log(`notifications: ${JSON.stringify(sent)}`);
}
// #endregion deliveries
