import { composeObservers, type Observer } from '@noetaris/harness';
import { expect, test, vi } from 'vitest';
import { saveOutput } from '../../../_shared/capture.ts';
import { callTools, say, scripted } from '../../../_shared/scripted.ts';
import { InMemorySessionStore } from '@noetaris/harness-store';
import { createResearchAgent } from '../../debugging/debug-sessions/research-agent.ts';
import { createToolAgent, weatherTools } from '../../tools/tool-loop/tool-loop.ts';
import { createUsageMeter } from '../cache-hits-and-cost/usage-meter.ts';
import { createAuditLog, createBufferedSender, type AuditRecord } from './audit-log.ts';

const question = { messages: [{ role: 'user' as const, content: 'Is it raining in Hanoi?' }] };
const twoCalls = () => scripted([callTools([{ name: 'get_weather', input: { city: 'Hanoi' } }]), say('Yes.')]);
const fixedClock = () => new Date('2026-01-01T09:00:00.000Z');

test('the audit log has one record for each thing that happened', async () => {
  const records: AuditRecord[] = [];
  const agent = createToolAgent(twoCalls(), weatherTools);

  // #region use
  const audit = createAuditLog((record) => records.push(record), fixedClock);
  await agent.run(question, { sessionId: 'chat-1', observer: audit });
  // #endregion use

  const lines = records.map((record) => JSON.stringify(record));
  expect(records.map((record) => record.what)).toEqual(['run started', 'step', 'tool called', 'step', 'step', 'run ended']);
  saveOutput(import.meta.url, 'audit', lines.join('\n'));
});

test('a run with a fork has one "run started" and one "run ended" record, whatever the number of branches', async () => {
  const records: AuditRecord[] = [];
  // This agent has a fork with two branches, "web" and "papers", and then a join step.
  const agent = createResearchAgent(new InMemorySessionStore());

  await agent.run({ topic: 'tea' }, { sessionId: 'research-1', observer: createAuditLog((record) => records.push(record)) });

  const whats = records.map((record) => record.what);
  expect(whats.filter((what) => what === 'run started')).toHaveLength(1);
  expect(whats.filter((what) => what === 'run ended')).toHaveLength(1);
  expect(whats.at(-1)).toBe('run ended');
  expect(records.at(-1)).toMatchObject({ signal: 'done' });
  // The step hooks are called for the fork "search", for the step of each branch, and for the join.
  expect(records.filter((record) => record.what === 'step').map((record) => record.step).sort()).toEqual(['combine', 'search', 'searchPapers', 'searchWeb']);
});

test('a tool error that goes back to the model still gives a complete log', async () => {
  const records: AuditRecord[] = [];
  const failing = { ...weatherTools, get_weather: { ...weatherTools.get_weather!, run: async () => Promise.reject(new Error('weather service down')) } };
  const agent = createToolAgent(twoCalls(), failing as typeof weatherTools);

  await agent.run(question, { observer: createAuditLog((record) => records.push(record)) });

  // The tool loop gives a tool's error back to the model, so the run still ends well.
  expect(records.at(-1)).toMatchObject({ what: 'run ended' });
});

test('a hook that throws does not break the run, and is reported', async () => {
  const agent = createToolAgent(twoCalls(), weatherTools);

  // #region errors
  const broken: Observer = {
    onStepStart: () => {
      throw new Error('log disk full');
    },
  };
  const reported: string[] = [];

  const outcome = await agent.run(question, {
    observer: broken,
    // Without this sink, the error goes to console.error.
    onObserverError: (error: unknown, ctx: { hookName: string }) => reported.push(`${ctx.hookName}: ${(error as Error).message}`),
  });
  // #endregion errors

  expect(outcome.signal).toBe('answer');
  expect(new Set(reported)).toEqual(new Set(['onStepStart: log disk full']));
});

test('composed observers all see the run', async () => {
  const records: AuditRecord[] = [];
  const meter = createUsageMeter();

  const agent = createToolAgent(twoCalls(), weatherTools);

  // #region compose-use
  const audit = createAuditLog((record) => records.push(record));
  await agent.run(question, { observer: composeObservers([audit, meter.observer]) });
  // #endregion compose-use

  expect(records.length).toBeGreaterThan(0);
  expect(meter.usage().get('mock')?.calls).toBe(2);
});

test('a buffered sender sends after the run, when flush is called', async () => {
  const send = vi.fn(async (_batch: AuditRecord[]) => {});
  const sender = createBufferedSender(send);

  await createToolAgent(twoCalls(), weatherTools).run(question, { observer: sender.observer });
  expect(send).not.toHaveBeenCalled();
  await sender.flush();

  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]![0].length).toBe(6);
});
