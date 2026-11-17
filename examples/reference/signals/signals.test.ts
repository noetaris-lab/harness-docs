import { createAgent, createHarness, field, type Observer } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';
import { expect, test } from 'vitest';
import { saveOutput } from '../../_shared/capture.ts';

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((done, fail) => {
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', () => (clearTimeout(timer), fail(signal.reason)), { once: true });
  });

type Mode = 'end' | 'ask' | 'throw' | 'slow' | 'slow-listening';

function build(mode: Mode) {
  const harness = createHarness()({ n: field<number>({ default: () => 0 }) })
    .store({ session: new InMemorySessionStore() })
    .loop((l) =>
      l
        .start()
        .step('first', {
          run: async (_state, ctx) => {
            if (mode === 'ask') await ctx.interrupt('ok?', 'q');
            if (mode === 'throw') throw new Error('boom');
            if (mode === 'slow') await wait(40);
            if (mode === 'slow-listening') await wait(1_000, ctx.signal);
            return { n: 1 };
          },
        })
        .step('second', { run: () => ({ n: 2 }), route: () => 'approved' })
        .on('approved')
        .end(),
    );
  return createAgent('demo', harness, {});
}

test('how each ending of a run looks from outside', async () => {
  const rows: string[] = ['ending                      outcome.signal  state.$error  onRunEnd signal  status phase'];
  const row = async (label: string, mode: Mode, stopAfterMs?: number) => {
    let seen = '';
    const observer: Observer = { onRunEnd: (_ctx, event) => void (seen = event.signal) };
    const agent = build(mode);
    const handle = agent.run({}, { sessionId: 's', observer });
    if (stopAfterMs !== undefined) setTimeout(() => handle.stop(), stopAfterMs);
    const outcome = await handle;
    const error = outcome.state.$error as Error | null;
    const status = await agent.status('s');
    rows.push(
      [label.padEnd(27), String(outcome.signal).padEnd(15), (error ? error.name : 'null').padEnd(13), seen.padEnd(16), status.phase].join(' '),
    );
    return { outcome, seen, status };
  };

  await row('the loop reached an end', 'end');
  await row('a step asked a question', 'ask');
  await row('a step threw', 'throw');
  const between = await row('stopped between two steps', 'slow', 10);
  await row('stopped inside a step', 'slow-listening', 10);

  expect(between.outcome.signal).toBeNull();
  expect(between.seen).toBe('$stopped');
  saveOutput(import.meta.url, 'signals', rows.join('\n'));
});
