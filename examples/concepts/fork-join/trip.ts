// #region fork
import { createAgent, createHarness, field } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** How often each branch step ran. */
export const ran: Record<string, number> = { flights: 0, hotels: 0 };

const harness = createHarness()({
  city: field<string>({ default: () => '' }),
  // One field for each branch. No reducer is needed: only one branch writes each of them.
  flight: field<string>({ default: () => '' }),
  hotel: field<string>({ default: () => '' }),
  plan: field<string>({ default: () => '' }),
})
  .store({ session: new InMemorySessionStore() })
  .loop((l) =>
    l
      .start()
      .fork('search')
      .branch('flights', (b) =>
        b
          .start()
          .step('findFlight', {
            run: async (state) => {
              ran.flights! += 1;
              await wait(60);
              return { flight: `flight to ${state.city}` };
            },
            route: () => 'found',
          })
          .on('found')
          .end(),
      )
      .branch('hotels', (b) =>
        b
          .start()
          .step('findHotel', {
            run: async (state, ctx) => {
              ran.hotels! += 1;
              await wait(60);
              // This branch asks a question. The other branch does not wait for it.
              const stars = await ctx.interrupt('How many stars?', 'stars');
              return { hotel: `${stars}-star hotel in ${state.city}` };
            },
            route: () => 'found',
          })
          .on('found')
          .end(),
      )
      // The join runs when every branch has ended. It sees what all of them wrote.
      .join('combine', {
        run: (state) => ({ plan: `${state.flight} + ${state.hotel}` }),
        route: () => 'planned',
      })
      .on('planned')
      .end(),
  );
// #endregion fork

// #region run
export async function main(): Promise<void> {
  const agent = createAgent('trip', harness, {});

  const started = Date.now();
  const paused = await agent.run({ city: 'Lisbon' }, { sessionId: 'trip-1' });
  const took = Date.now() - started;
  console.log(`first run: signal ${paused.signal}, both branches took ${took < 110 ? 'about 60 ms together' : 'longer than expected'}`);

  // A pause inside a fork: the open questions are in the status, not in the outcome's state.
  const status = await agent.status('trip-1');
  if (status.phase !== 'paused') throw new Error('expected a paused session');
  for (const pending of status.pendingInterrupts) {
    console.log(`open question: "${pending.prompt}" at ${pending.step}`);
  }

  const done = await agent.resume(4, 'trip-1', 'stars');
  console.log(`after the answer: signal ${done.signal}, plan "${done.state.plan}"`);
  console.log(`findFlight ran ${ran.flights}x, findHotel ran ${ran.hotels}x`);
}
// #endregion run
