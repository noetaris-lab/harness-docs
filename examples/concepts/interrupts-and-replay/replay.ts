// #region unsafe
import { createAgent, createHarness, field } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';

/** A line for everything that happens outside the state, such as sending a mail. */
const effects: string[] = [];
const effect = (what: string) => {
  effects.push(what);
  console.log(`    effect: ${what}`);
};

const schema = {
  amount: field<number>({ default: () => 0 }),
  status: field<string>({ default: () => 'new' }),
};

/** The step does something, then asks. After the answer it runs again from the top. */
const unsafe = createHarness()(schema)
  .store({ session: new InMemorySessionStore() })
  .loop((l) =>
    l
      .start()
      .step('refund', {
        run: async (state, ctx) => {
          effect(`mail "a refund of ${state.amount} is being checked"`);
          const approved = await ctx.interrupt({ question: `Refund ${state.amount}?` }, 'approve');
          if (approved) effect(`pay ${state.amount}`);
          return { status: approved ? 'refunded' : 'refused' };
        },
        route: () => 'done',
      })
      .on('done')
      .end(),
  );
// #endregion unsafe

// #region safe
/** The same work in two steps: everything before the question is in a step of its own. */
const safe = createHarness()(schema)
  .store({ session: new InMemorySessionStore() })
  .loop((l) =>
    l
      .start()
      .step('notify', {
        run: (state) => {
          effect(`mail "a refund of ${state.amount} is being checked"`);
          return { status: 'waiting' };
        },
      })
      .step('refund', {
        run: async (state, ctx) => {
          // Nothing with an effect before this line.
          const approved = await ctx.interrupt({ question: `Refund ${state.amount}?` }, 'approve');
          if (approved) effect(`pay ${state.amount}`);
          return { status: approved ? 'refunded' : 'refused' };
        },
        route: () => 'done',
      })
      .on('done')
      .end(),
  );
// #endregion safe

// #region run
async function refund(name: string, harness: typeof unsafe): Promise<void> {
  const agent = createAgent(name, harness, {});
  console.log(`${name}:`);

  console.log('  run');
  const paused = await agent.run({ amount: 40 }, { sessionId: 'ticket-7' });
  const open = paused.state.$interrupt as { interruptId: string; prompt: { question: string } };
  console.log(`  paused: signal ${paused.signal}, question "${open.prompt.question}", id "${open.interruptId}"`);
  console.log(`  state while paused: status "${paused.state.status}"`);

  console.log('  resume with true');
  const done = await agent.resume(true, 'ticket-7', open.interruptId);
  console.log(`  ended: signal ${done.signal}, status "${done.state.status}"`);
}

export async function main(): Promise<void> {
  await refund('unsafe', unsafe);
  await refund('safe', safe);
}
// #endregion run

// #region two
/** Two questions in one step. Each has its own id, and each answer is kept. */
export async function twoQuestions(): Promise<void> {
  let attempts = 0;
  const harness = createHarness()({ plan: field<string>({ default: () => '' }) })
    .store({ session: new InMemorySessionStore() })
    .loop((l) =>
      l
        .start()
        .step('ask', {
          run: async (_state, ctx) => {
            attempts += 1;
            const size = await ctx.interrupt('Which size?', 'size');
            const colour = await ctx.interrupt('Which colour?', 'colour');
            return { plan: `${size}, ${colour}` };
          },
          route: () => 'done',
        })
        .on('done')
        .end(),
    );
  const agent = createAgent('order', harness, {});

  let outcome = await agent.run({}, { sessionId: 'order-1' });
  while (outcome.signal === '$interrupt') {
    const open = outcome.state.$interrupt as { interruptId: string; prompt: string };
    const answer = open.interruptId === 'size' ? 'large' : 'green';
    console.log(`attempt ${attempts} paused on "${open.prompt}" -> answer "${answer}"`);
    outcome = await agent.resume(answer, 'order-1', open.interruptId);
  }
  console.log(`attempt ${attempts} finished: plan "${outcome.state.plan}"`);
}
// #endregion two

// #region catch
import { isInterruptPause } from '@noetaris/harness';

/** A payment service that is down. */
const pay = async (): Promise<void> => {
  throw new Error('the payment service is down');
};

/** A step that asks inside a `try`. The `catch` passes the pause on, and handles real failures. */
export async function askInsideTry(): Promise<void> {
  const harness = createHarness()({ status: field<string>({ default: () => 'new' }) })
    .store({ session: new InMemorySessionStore() })
    .loop((l) =>
      l
        .start()
        .step('refund', {
          run: async (_state, ctx) => {
            try {
              const approved = await ctx.interrupt('Refund 40?', 'approve');
              if (approved) await pay();
              return { status: approved ? 'refunded' : 'refused' };
            } catch (error) {
              if (isInterruptPause(error)) throw error; // the pause: always pass it on
              return { status: `failed: ${(error as Error).message}` }; // a real failure of pay()
            }
          },
          route: () => 'done',
        })
        .on('done')
        .end(),
    );
  const agent = createAgent('refunds', harness, {});

  const paused = await agent.run({}, { sessionId: 'ticket-9' });
  console.log(`run:    signal ${paused.signal}, status "${paused.state.status}"`);
  const done = await agent.resume(true, 'ticket-9', 'approve');
  console.log(`resume: signal ${done.signal}, status "${done.state.status}"`);
}
// #endregion catch

export const allEffects = effects;
