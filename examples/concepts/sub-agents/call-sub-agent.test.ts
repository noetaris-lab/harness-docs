import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { createAgent, createHarness, field } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';
import { callSubAgent, log, main, secondTurn } from './call-sub-agent.ts';

test("a sub agent's question pauses the caller, and the sub agent's work runs once", async () => {
  const output = await captureOutput(main);

  expect(output).toContain('the writer paused: signal $interrupt');
  expect(output).toContain('question: Use the paid archive for "tide pools"?');
  expect(output).toContain('id: article-1:research-1:paid');
  expect(output).toContain('the writer ended: signal done, draft "Draft based on 3 articles about tide pools"');
  // The caller's step ran twice (it was replayed). The search ran once.
  expect(log.filter((line) => line === 'writer started the step research')).toHaveLength(2);
  expect(log.filter((line) => line.startsWith('researcher searched'))).toEqual(['researcher searched (paid sources)']);
  saveOutput(import.meta.url, 'call-sub-agent', output);
});

test('a second turn of the caller starts a new sub session, and the sub agent runs again', async () => {
  const output = await captureOutput(secondTurn);

  expect(output).toContain('turn 2 paused, id: article-1:research-2:paid');
  expect(output).toContain('turn 2 ended: signal done, draft "Draft based on 3 articles about kelp forests"');
  expect(log.filter((line) => line.startsWith('researcher searched'))).toEqual([
    'researcher searched (paid sources)',
    'researcher searched (free sources)',
  ]);
  saveOutput(import.meta.url, 'second-turn', output);
});

/** A ctx for `callSubAgent` outside a real step: it answers every question with `answer`. */
function fakeCaller(signal: AbortSignal, answer: unknown) {
  return { runId: 'caller-run', signal, interrupt: async () => answer };
}

test('a sub agent session that an earlier call still runs fails the step with a clear error', async () => {
  const store = new InMemorySessionStore();
  let finish = () => {};
  const slow = createAgent(
    'slow',
    createHarness()({ done: field<boolean>({ default: () => false }) })
      .store({ session: store })
      .loop((l) =>
        l
          .start()
          .step('work', {
            run: async () => {
              await new Promise<void>((resolve) => (finish = resolve));
              return { done: true };
            },
            route: () => 'done',
          })
          .on('done')
          .end(),
      ),
    {},
  );
  const earlier = slow.run({}, { sessionId: 'sub-1' });
  await new Promise((resolve) => setTimeout(resolve, 10));

  await expect(callSubAgent(slow, store, 'sub-1', {}, fakeCaller(new AbortController().signal, true))).rejects.toThrow(
    'sub agent session sub-1 is still running',
  );
  finish();
  await earlier;
});

test('a stopped caller also stops a sub agent it resumes', async () => {
  const store = new InMemorySessionStore();
  const worked: string[] = [];
  const asking = createAgent(
    'asking',
    createHarness()({ done: field<boolean>({ default: () => false }) })
      .store({ session: store })
      .loop((l) =>
        l
          .start()
          .step('ask', {
            run: async (_state, ctx) => {
              await ctx.interrupt({ question: 'go on?' }, 'go');
              return {};
            },
            route: () => 'next',
          })
          .on('next')
          .to('work')
          .step('work', {
            run: async () => {
              worked.push('work');
              return { done: true };
            },
            route: () => 'done',
          })
          .on('done')
          .end(),
      ),
    {},
  );
  const first = await asking.run({}, { sessionId: 'sub-2' });
  expect(first.signal).toBe('$interrupt');

  const stopped = new AbortController();
  stopped.abort();
  await expect(callSubAgent(asking, store, 'sub-2', {}, fakeCaller(stopped.signal, true))).rejects.toThrow(
    'sub agent asking was stopped',
  );
  expect(worked).toEqual([]);
});
