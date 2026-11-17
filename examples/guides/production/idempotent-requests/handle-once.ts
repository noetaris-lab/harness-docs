import { createAgent, createHarness, field, type SessionStore } from '@noetaris/harness';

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

// #region handle
/**
 * Handles one delivery. `notify` is the handler's own side effect, for example a mail.
 * A delivery that arrives a second time changes nothing and notifies nobody.
 */
export async function handleDelivery(agent: OrderAgent, delivery: Delivery, notify: (text: string) => Promise<void>) {
  let ran = false;

  const outcome = await agent.run(
    { events: [delivery.event] },
    {
      // One session for each order. One request for each delivery.
      sessionId: `order-${delivery.orderId}`,
      requestId: delivery.id,
      // A run that really runs calls this hook. A repeat calls no hook at all.
      observer: { onRunStart: () => void (ran = true) },
    },
  );

  // The agent did not run again. Do not repeat your own effect either.
  if (!ran) return 'duplicate';
  if (outcome.signal !== 'done') return 'failed';

  await notify(String(outcome.state.summary));
  return 'handled';
}
// #endregion handle
