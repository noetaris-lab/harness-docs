import { expect, test } from 'vitest';
import { saveOutput } from '../../../_shared/capture.ts';
// #region helpers
import type { DebugStop } from '@noetaris/harness';
import { InMemorySessionStore } from '@noetaris/harness-store';
import { createReviewAgent } from './review-agent.ts';

/** The state as text, without the framework's own keys, which start with $. */
const own = (values: Record<string, unknown> | undefined) =>
  JSON.stringify(Object.fromEntries(Object.entries(values ?? {}).filter(([key]) => !key.startsWith('$'))));

/** One line that says where the run is held. */
function show(stop: DebugStop): string {
  if (stop.kind === 'end') return `end        signal=${stop.outcome.signal} decision=${JSON.stringify(stop.outcome.state.decision)}`;
  const state = own(stop.state.values);
  if (stop.kind === 'interrupt') return `interrupt  ${JSON.stringify(stop.prompt)}`;
  return `step       reason=${stop.reason} last=${stop.last?.name ?? '-'} next=${stop.next} state=${state}`;
}
// #endregion helpers

test('step through a run, one step at a time', async () => {
  // #region step
  const agent = createReviewAgent(new InMemorySessionStore());
  const lines: string[] = [];

  const dbg = agent.debug({ income: 80_000 }, { sessionId: 'app-1' });

  let stop = await dbg.current; // held before the first step
  lines.push(show(stop));
  while (stop.kind !== 'end') {
    stop = await dbg.next(); // run one step
    lines.push(show(stop));
  }
  // #endregion step

  expect(lines).toHaveLength(4);
  expect(lines[1]).toContain('last=score next=review');
  expect(lines[3]).toContain('signal=done');
  saveOutput(import.meta.url, 'step', lines.join('\n'));
});

test('a breakpoint with a condition, a state edit, and an answer', async () => {
  const agent = createReviewAgent(new InMemorySessionStore());
  const lines: string[] = [];

  // #region breakpoint
  const dbg = agent.debug({ income: 10_000 }, { sessionId: 'app-2' });

  await dbg.current; // wait until the run is held at its start
  // Stop before "review", but only for low scores.
  dbg.setBreakpoint('review', (state) => (state.score as number) < 0.5);
  let stop = await dbg.continue();
  lines.push(show(stop));
  // #endregion breakpoint

  // #region what-ran
  // What did the step before do?
  if (stop.kind === 'step') lines.push(`           score saw ${own(stop.last?.before?.values)} and returned ${own(stop.last?.update?.values)}`);
  // #endregion what-ran

  // #region interrupt
  stop = await dbg.continue(); // "review" asks its question
  lines.push(show(stop));
  if (stop.kind === 'interrupt') stop = await dbg.answer(true); // held before the step runs again
  lines.push(show(stop));
  stop = await dbg.continue();
  lines.push(show(stop));
  // #endregion interrupt

  expect(lines[0]).toContain('reason=breakpoint');
  expect(lines[2]).toContain('interrupt');
  expect(lines[3]).toContain('reason=resume');
  expect(lines[4]).toContain('approved by a person, applicant notified');
  saveOutput(import.meta.url, 'breakpoint', lines.join('\n'));
});

test('setState changes what the next step sees', async () => {
  const agent = createReviewAgent(new InMemorySessionStore());

  // #region set-state
  const dbg = agent.debug({ income: 10_000 }, { sessionId: 'app-3' });
  await dbg.current;
  dbg.setBreakpoint('review');
  let stop = await dbg.continue();

  // What would happen with a good score? Change it before "review" runs.
  if (stop.kind === 'step') dbg.setState({ score: 0.9 });
  stop = await dbg.continue();
  // #endregion set-state

  expect(stop.kind === 'end' && stop.outcome.state.decision).toBe('approved, applicant notified');
});

test('the session is locked while it is debugged, and stop() ends it', async () => {
  const agent = createReviewAgent(new InMemorySessionStore());
  const dbg = agent.debug({ income: 10_000 }, { sessionId: 'app-4' });
  await dbg.current;

  expect(() => agent.run({}, { sessionId: 'app-4' })).toThrow(expect.objectContaining({ name: 'SessionInDebugError' }));
  await dbg.next();
  await expect(Promise.all([dbg.next(), dbg.next()])).rejects.toMatchObject({ name: 'DebugCommandError', reason: 'busy' });
  const end = await dbg.stop();

  expect(end.kind).toBe('end');
  await expect(dbg.next()).rejects.toMatchObject({ reason: 'ended' });
});
