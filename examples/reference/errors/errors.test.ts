import { createAgent, createHarness, field, required, runtime } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';
import { expect, test } from 'vitest';
import { saveOutput } from '../../_shared/capture.ts';

const nameOf = (fn: () => unknown): string => {
  try {
    fn();
    return 'nothing thrown';
  } catch (error) {
    return (error as Error).name;
  }
};

function build(route: () => string = () => 'done') {
  return createHarness<{ model: string; user: string }>()({ n: field<number>({ default: () => 0 }) })
    .provide('model', required())
    .provide('user', runtime())
    .store({ session: new InMemorySessionStore() })
    .loop((l) => l.start().step('work', { run: () => ({ n: 1 }), route }).on('done').end());
}

test('where each kind of error shows up', async () => {
  const lines: string[] = [];
  const harness = build();
  const agent = createAgent('a', harness, { model: 'm' });

  // Mistakes in createAgent are thrown at once.
  lines.push(`createAgent without a required slot:   throws ${nameOf(() => createAgent('a', harness, {} as never))}`);
  lines.push(`createAgent with an unknown slot:      throws ${nameOf(() => createAgent('a', harness, { model: 'm', other: 1 } as never))}`);
  lines.push(`createAgent with a runtime slot:       throws ${nameOf(() => createAgent('a', harness, { model: 'm', user: 'u' } as never))}`);

  // Mistakes in the resources of a run. The call is not awaited inside the first `try`, so
  // an error caught there was thrown by `agent.run` itself, before a handle existed.
  const how = async (resources: Record<string, unknown>) => {
    let handle;
    try {
      // The types refuse these resources; the cast lets them reach the checks at run time.
      handle = agent.run({}, resources as never);
    } catch (error) {
      return `throws ${(error as Error).name}`;
    }
    try {
      const outcome = await handle;
      return outcome.signal === '$error' ? `resolves with $error: ${outcome.state.$error?.name}` : `resolves with ${outcome.signal}`;
    } catch (error) {
      return `rejects ${(error as Error).name}`;
    }
  };
  lines.push(`run without a runtime slot:            ${await how({})}`);
  lines.push(`run with an unknown key:               ${await how({ user: 'u', other: 1 })}`);
  lines.push(`run with a required slot:              ${await how({ user: 'u', model: 'm' })}`);
  lines.push(`run with an empty sessionId:           ${await how({ user: 'u', sessionId: '' })}`);

  // A mistake in the loop: a signal with no route.
  const broken = createAgent('b', build(() => 'nope'), { model: 'm' });
  lines.push(`a signal with no .on():                ${await broken.run({}, { user: 'u' }).then(() => 'resolves', (error: Error) => `rejects ${error.name}`)}`);

  // resume with nothing to resume.
  lines.push(`resume with no open question:          ${await agent.resume(true, 'no-such-session', 'q', { user: 'u' }).then(() => 'resolves', (error: Error) => `rejects ${error.name}`)}`);

  // A failure during the run: the handle resolves, and the error is in state.$error.
  const resolved = (outcome: { signal: string | null; state: { $error: { name: string } | null } }) =>
    `resolves with ${outcome.signal}: ${outcome.state.$error?.name}`;

  const failing = createHarness()({ n: field<number>({ default: () => 0 }) })
    .loop((l) => l.start()
      .step('work', { run: () => { throw new RangeError('out of range'); }, route: () => 'done' })
      .on('done').end());
  lines.push(`a step that throws:                    ${resolved(await createAgent('c', failing, {}).run({}, {}))}`);

  // agent.run on a session that waits for an answer.
  const asking = createHarness()({ n: field<number>({ default: () => 0 }) })
    .store({ session: new InMemorySessionStore() })
    .loop((l) => l.start()
      .step('ask', { run: async (_state, ctx) => { await ctx.interrupt('Go on?', 'q'); return {}; }, route: () => 'done' })
      .on('done').end());
  const waiting = createAgent('d', asking, {});
  await waiting.run({}, { sessionId: 's' });
  lines.push(`run on a session that waits:           ${resolved(await waiting.run({}, { sessionId: 's' }))}`);

  expect(lines.join('\n')).toContain('MissingSlotError');
  expect(lines.filter((line) => line.includes('resolves with $error'))).toHaveLength(2);
  saveOutput(import.meta.url, 'errors', lines.join('\n'));
});
