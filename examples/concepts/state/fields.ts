// #region schema
import { createAgent, createHarness, field } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';

const harness = createHarness()({
  // A reducer: an update is merged into the value. Here it is appended.
  notes: field<string[]>({ default: () => ['session opened'], reduce: (all, more) => [...all, ...more] }),
  // A reducer can be any merge rule. This one keeps the larger number.
  highest: field<number>({ default: () => 0, reduce: (current, update) => Math.max(current, update) }),
  // No reducer: an update replaces the value.
  status: field<string>({ default: () => 'new' }),
  // No default: the value is undefined until something sets it.
  owner: field<string | undefined>(),
})
  // #endregion schema
  // #region steps
  // An in-memory session store: a later turn can continue an earlier one.
  .store({ session: new InMemorySessionStore() })
  .loop((l) =>
    l
      .start()
      .step('first', {
        // A step returns only the fields it wants to change.
        run: () => ({ notes: ['first ran'], highest: 5, status: 'working' }),
      })
      .step('second', {
        run: (state) => ({
          // The step sees the merged state, with the note of `first` already in it.
          notes: [`second saw ${state.notes.length} note`],
          // 3 is lower than 5, so the reducer keeps 5.
          highest: 3,
          status: 'done',
        }),
        route: () => 'finished',
      })
      .on('finished')
      .end(),
  );
// #endregion steps

// #region run
export async function main(): Promise<void> {
  const agent = createAgent('notes', harness, {});
  // Print the four declared fields, and leave out the fields the harness owns.
  const show = (label: string, state: object) =>
    console.log(`${label}: ${JSON.stringify(state, ['notes', 'highest', 'status', 'owner'])}`);

  // Turn 1 starts the session from the defaults. The input is merged into them through the reducers.
  const first = await agent.run({ notes: ['from the input'], owner: 'ana' }, { sessionId: 's1' });
  show('after turn 1', first.state);

  // Turn 2 on the same session starts from the saved state. The input is merged in through the reducers.
  const second = await agent.run({ notes: ['second turn'], highest: 9 }, { sessionId: 's1' });
  show('after turn 2', second.state);
}
// #endregion run
