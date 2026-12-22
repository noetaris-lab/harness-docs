// #region harness
import { createAgent, createHarness, field, type CheckpointMode, type Observer } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';

/** Builds an order pipeline on `store`. `charges` counts how often the card was charged. */
function pipeline(store: InMemorySessionStore, charges: { count: number }, diesInShip: boolean) {
  return createHarness()({
    done: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
  })
    .store({ session: store })
    .loop((l) =>
      l
        .start()
        .step('reserve', { run: () => ({ done: ['reserve'] }) })
        .step('charge', {
          run: () => {
            charges.count += 1;
            return { done: ['charge'] };
          },
        })
        .step('ship', {
          // The first process "dies" here: the step never returns, and nothing more is saved.
          run: () => (diesInShip ? new Promise<never>(() => {}) : { done: ['ship'] }),
          route: () => 'shipped',
        })
        .on('shipped')
        .end(),
    );
}
// #endregion harness

// #region crash
/** One order, handled by a process that dies in `ship` and then by a second process. */
export async function crashAndContinue(checkpoint: CheckpointMode): Promise<void> {
  const store = new InMemorySessionStore();
  const charges = { count: 0 };
  const saved: string[] = [];
  const watcher: Observer = { onCheckpoint: (_ctx, event) => void saved.push(`before ${event.step}`) };

  // Process 1 starts the order and dies.
  const first = createAgent('orders', pipeline(store, charges, true), {}, { checkpoint, instanceId: 'process-1', observer: watcher });
  void first.run({}, { sessionId: 'order-9', requestId: 'req-1' });
  await new Promise((tick) => setTimeout(tick, 30));
  // Process 2 looks at the session in the store, then gets the same request again.
  const second = createAgent('orders', pipeline(store, charges, false), {}, { checkpoint, instanceId: 'process-2' });
  const status = await second.status('order-9');
  console.log(`  after the crash: phase ${status.phase}${'step' in status && status.step ? `, next step ${status.step}` : ''}`);
  console.log(`  checkpoints saved: ${saved.join(', ') || 'none'}`);

  const outcome = await second.run({}, { sessionId: 'order-9', requestId: 'req-1' });
  console.log(`  second process: signal ${outcome.signal}, steps done ${JSON.stringify(outcome.state.done)}`);
  console.log(`  the card was charged ${charges.count}x`);

  const history = await store.loadHistory('orders', 'order-9');
  console.log(`  stored runs: ${history.map((run) => `${run.phase}${run.phase === 'running' ? `→${String(run.step)}` : ''}`).join(', ')}`);
}

export async function main(): Promise<void> {
  console.log("checkpoint: 'off' (the default)");
  await crashAndContinue('off');
  console.log("checkpoint: 'step'");
  await crashAndContinue('step');
}
// #endregion crash
