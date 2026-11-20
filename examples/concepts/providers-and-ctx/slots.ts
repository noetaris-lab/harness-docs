// #region ctx
import { createAgent, createHarness, field, required, runtime } from '@noetaris/harness';

/** Everything the steps need from outside. */
interface Ctx {
  /** The same for every agent built on this harness. */
  clock: () => string;
  /** Fixed for one agent, when the agent is created. */
  greeting: string;
  /** Different for each run. */
  user: { name: string };
}
// #endregion ctx

// #region harness
const harness = createHarness<Ctx>()({
  lines: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
})
  .provide('clock', () => '09:00') // a value: hard-coded
  .provide('greeting', required()) // a placeholder: createAgent must give the value
  .provide('user', runtime()) // a placeholder: every agent.run must give the value
  .loop((l) =>
    l
      .start()
      .step('greet', {
        run: (_state, ctx) => ({
          // Your three slots, and two of the values the harness adds by itself.
          lines: [
            `${ctx.greeting}, ${ctx.user.name}! It is ${ctx.clock()}.`,
            `(agent ${ctx.agentId}, session ${ctx.sessionId})`,
          ],
        }),
        route: () => 'done',
      })
      .on('done')
      .end(),
  );
// #endregion harness

// #region agents
// Two agents from one harness. They differ in the required slot.
export const formal = createAgent('formal', harness, { greeting: 'Good morning' });
export const casual = createAgent('casual', harness, { greeting: 'Hi' });
// #endregion agents

// #region run
export async function main(): Promise<void> {
  const print = (state: Record<string, unknown>) => (state.lines as string[]).forEach((line) => console.log(line));

  // The runtime slot comes with each run, next to reserved keys such as sessionId.
  print((await formal.run({}, { user: { name: 'Ana' }, sessionId: 'visit-1' })).state);
  print((await casual.run({}, { user: { name: 'Binh' }, sessionId: 'visit-2' })).state);
}
// #endregion run

// #region mistakes
/** What happens when a slot is given in the wrong place, or not at all. */
export async function mistakes(): Promise<void> {
  const attempts: Array<[string, () => unknown]> = [
    // None of these compile. The harness checks them again at run time, for callers without types.
    // @ts-expect-error The runtime slot is missing.
    ['run without the runtime slot', () => formal.run({}, {})],
    // @ts-expect-error A required slot is not a run resource.
    ['run with the required slot', () => formal.run({}, { user: { name: 'Ana' }, greeting: 'Hello' })],
    // @ts-expect-error The key is not a slot.
    ['run with an unknown key', () => formal.run({}, { user: { name: 'Ana' }, colour: 'blue' })],
    // @ts-expect-error The required slot is missing.
    ['agent without the required slot', () => createAgent('broken', harness, {})],
  ];
  for (const [what, attempt] of attempts) {
    try {
      await attempt();
      console.log(`${what}: no error`);
    } catch (error) {
      console.log(`${what}:\n  ${(error as Error).name}: ${(error as Error).message}`);
    }
  }
}
// #endregion mistakes
