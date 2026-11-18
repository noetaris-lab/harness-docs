import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { say, scripted } from '../../_shared/scripted.ts';
import { runScenario, scenarios } from './stop.ts';

test('a stop ends a run in a different way depending on where it lands', async () => {
  const output = await captureOutput(async () => {
    for (const scenario of scenarios) {
      await runScenario(scripted([say('Once upon a time…')], { latencyMs: 200 }), scenario);
    }
  });

  const blocks = output.trim().split(/\n(?=\S)/);
  expect(blocks[0]).toContain('signal: done');
  expect(blocks[0]).toContain('step save ran: true');
  // The call is cut. A stop is not an error: the run ends with signal null and no $error.
  expect(blocks[1]).toContain('signal: null');
  expect(blocks[1]).not.toContain('$error');
  expect(blocks[1]).toContain('model call: cut short, step save ran: false');
  // The call finishes, then the run stops at the step boundary.
  expect(blocks[2]).toContain('signal: null');
  expect(blocks[2]).toContain('model call: ran to its end, step save ran: false');
  // The caller's signal stops the run in the same way as stop().
  expect(blocks[3]).toContain('signal: null');
  expect(blocks[3]).toContain('model call: cut short, step save ran: false');
  // A timeout is not a stop: the step failed with a TimeoutError.
  expect(blocks[4]).toContain('signal: $error, $error: TimeoutError');
  saveOutput(import.meta.url, 'stop', output);
});

test('a stopped session is paused, continues with run(), and cannot be resumed', async () => {
  const { createAgent, createHarness, field } = await import('@noetaris/harness');
  const { InMemorySessionStore } = await import('@noetaris/harness-store');
  let release = () => {};
  const harness = createHarness()({ log: field<string[]>({ default: () => [], reduce: (a, b) => [...a, ...b] }) })
    .store({ session: new InMemorySessionStore() })
    .loop((l) =>
      l
        .start()
        .step('first', { run: () => new Promise<{ log: string[] }>((done) => (release = () => done({ log: ['first'] }))) })
        .step('second', { run: () => ({ log: ['second'] }), route: () => 'done' })
        .on('done')
        .end(),
    );
  const agent = createAgent('stoppable', harness, {});

  const run = agent.run({}, { sessionId: 's' });
  await new Promise((done) => setTimeout(done, 10));
  run.stop();
  release();
  const stopped = await run;

  expect(stopped.signal).toBeNull();
  expect(await agent.status('s')).toMatchObject({ phase: 'paused', step: 'second', pendingInterrupts: [] });
  let resumeError: unknown;
  try {
    await agent.resume('x', 's', 'any');
  } catch (error) {
    resumeError = error;
  }
  expect((resumeError as Error)?.name ?? (await agent.resume('x', 's', 'any').then((o) => (o.state.$error)?.name))).toBe('NoInterruptError');
  const continued = await agent.run({}, { sessionId: 's' });
  expect(continued.signal).toBe('done');
  expect(continued.state.log).toEqual(['first', 'second']);
});

test('stop() aborts ctx.signal with and without a signal resource, and leaves the caller\'s signal open', async () => {
  const { createAgent, createHarness, field } = await import('@noetaris/harness');
  const probe = (seen: { aborted?: boolean }) => {
    let release = () => {};
    const harness = createHarness()({ done: field<boolean>({ default: () => false }) }).loop((l) =>
      l
        .start()
        .step('wait', {
          run: async (_state, ctx) => {
            await new Promise<void>((done) => (release = done));
            seen.aborted = ctx.signal.aborted;
            return { done: true };
          },
        })
        .step('after', { run: () => ({}), route: () => 'done' })
        .on('done')
        .end(),
    );
    return { agent: createAgent('probe', harness, {}), release: () => release() };
  };

  // No signal resource: stop() aborts ctx.signal.
  const plain = { aborted: undefined as boolean | undefined };
  const a = probe(plain);
  const runA = a.agent.run({}, {});
  await new Promise((done) => setTimeout(done, 10));
  runA.stop();
  a.release();
  expect((await runA).signal).toBeNull();
  expect(plain.aborted).toBe(true);

  // With a signal resource: ctx.signal is a signal of the run. stop() aborts it too; the caller's signal stays open.
  const withResource = { aborted: undefined as boolean | undefined };
  const b = probe(withResource);
  const controller = new AbortController();
  const runB = b.agent.run({}, { signal: controller.signal });
  await new Promise((done) => setTimeout(done, 10));
  runB.stop();
  b.release();
  expect((await runB).signal).toBeNull();
  expect(withResource.aborted).toBe(true);
  expect(controller.signal.aborted).toBe(false);
});
