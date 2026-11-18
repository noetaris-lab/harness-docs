import { createAgent, createHarness, field, type ErrorInfo } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';
import { expect, test } from 'vitest';
import { saveOutput } from '../../../_shared/capture.ts';
import { runTurn } from './retry-turn.ts';

/** An agent with two steps. The second one fails `failures` times. */
function flakyAgent(failures: number) {
  const counts = { prepare: 0, send: 0 };
  const harness = createHarness()({
    log: field<string[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
    ask: field<boolean>({ default: () => false }),
  })
    .store({ session: new InMemorySessionStore() })
    .loop((l) =>
      l
        .start()
        .step('prepare', {
          run: async (state, ctx) => {
            counts.prepare += 1;
            if (state.ask) await ctx.interrupt('ok?', 'q');
            return { log: ['prepared'] };
          },
        })
        .step('send', {
          run: () => {
            counts.send += 1;
            if (counts.send <= failures) throw new Error(`the mail server is down (try ${counts.send})`);
            return { log: ['sent'] };
          },
          route: () => 'done',
        })
        .on('done')
        .end(),
    );
  return { agent: createAgent('mailer', harness, {}), counts };
}

test('a failed turn is retried from the step that failed', async () => {
  const { agent, counts } = flakyAgent(2);
  const lines: string[] = [];

  const outcome = await runTurn(agent, { log: ['request received'] }, {
    sessionId: 's1',
    requestId: 'mail-1',
    delayMs: 1,
    onRetry: (attempt, reason) => lines.push(`attempt ${attempt} after: ${reason}`),
  });
  lines.push(`signal: ${outcome.signal}`, `log: ${JSON.stringify(outcome.state.log)}`, `prepare ran ${counts.prepare}x, send ran ${counts.send}x`);

  // The input was merged once, and the step that had finished did not run again.
  expect(outcome.state.log).toEqual(['request received', 'prepared', 'sent']);
  expect(counts).toEqual({ prepare: 1, send: 3 });
  saveOutput(import.meta.url, 'retry-turn', lines.join('\n'));
});

test('it gives up after the last attempt and returns the failed outcome', async () => {
  const { agent, counts } = flakyAgent(10);

  const outcome = await runTurn(agent, {}, { sessionId: 's1', requestId: 'mail-1', attempts: 3, delayMs: 1 });

  expect(outcome.signal).toBe('$error');
  expect((outcome.state.$error as ErrorInfo).message).toBe('the mail server is down (try 3)');
  expect(counts.send).toBe(3);
});

test('a turn that waits for a person is not retried', async () => {
  const { agent, counts } = flakyAgent(0);
  await agent.run({ ask: true }, { sessionId: 's1', requestId: 'mail-1' });

  const outcome = await runTurn(agent, {}, { sessionId: 's1', requestId: 'mail-2', delayMs: 1 });

  expect((outcome.state.$error as ErrorInfo).name).toBe('SessionPendingInterruptError');
  expect(counts.prepare).toBe(1);
});
