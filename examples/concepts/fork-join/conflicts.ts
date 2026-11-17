// #region conflicts
import { createAgent, createHarness, field, type FieldDefinition } from '@noetaris/harness';

/** A fork with two branches that both write `notes`, and a join that changes nothing. */
function twoWriters(notes: FieldDefinition<string[]>) {
  return createHarness()({ notes }).loop((l) =>
    l
      .start()
      .fork('both')
      .branch('a', (b) => b.start().step('writeA', { run: () => ({ notes: ['from a'] }), route: () => 'ok' }).on('ok').end())
      .branch('b', (b) => b.start().step('writeB', { run: () => ({ notes: ['from b'] }), route: () => 'ok' }).on('ok').end())
      .join('after', { run: () => ({}), route: () => 'done' })
      .on('done')
      .end(),
  );
}

export async function main(): Promise<void> {
  // 1. No reducer: the harness cannot know which branch should win, so the run rejects.
  const plain = twoWriters(field<string[]>({ default: () => [] }));
  try {
    await createAgent('plain', plain, {}).run({}, {});
  } catch (error) {
    console.log(`without a reducer: ${(error as Error).name}`);
    console.log(`  ${(error as Error).message}`);
  }

  // 2. With a reducer, both writes are kept.
  const reduced = twoWriters(field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }));
  const empty = await createAgent('reduced', reduced, {}).run({}, {});
  console.log(`with a reducer, empty before the fork: ${JSON.stringify(empty.state.notes)}`);

  // 3. The same, when the field already has a value before the fork.
  const filled = await createAgent('reduced', reduced, {}).run({ notes: ['before the fork'] }, {});
  console.log(`with a reducer, one note before the fork: ${JSON.stringify(filled.state.notes)}`);
}
// #endregion conflicts
