import { createAgent, createHarness, field, type SessionStore } from '@noetaris/harness';

/** A job that takes a moment, so that two workers can meet on the same session. */
export function createWorker(store: SessionStore, instanceId: string) {
  const harness = createHarness()({
    log: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
  })
    .store({ session: store })
    .loop((l) =>
      l
        .start()
        .step('work', {
          run: async () => {
            await new Promise((done) => setTimeout(done, 100));
            return { log: [`${instanceId} worked`] };
          },
          route: () => 'done',
        })
        .on('done')
        .end(),
    );
  // The fourth argument holds the agent options. `instanceId` names this process.
  return createAgent('job', harness, {}, { instanceId });
}
