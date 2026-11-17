import { InMemorySessionStore } from '@noetaris/harness-store';
import { expect, test } from 'vitest';
import { saveOutput } from '../../../_shared/capture.ts';
import { createResearchAgent } from './research-agent.ts';

test('step into a fork, and drive one branch at a time', async () => {
  const agent = createResearchAgent(new InMemorySessionStore());
  const lines: string[] = [];

  // #region fork
  const dbg = agent.debug({ topic: 'tea' }, { sessionId: 'research-1' });
  await dbg.current; // held before the fork "search"

  await dbg.stepInto(); // every branch is now held before its first step
  for (const frame of dbg.frames) lines.push(`frame ${JSON.stringify(frame.frame)}  ${frame.status}  next=${frame.next ?? '-'}`);

  // A branch path is an array of branch names.
  dbg.focus(['papers']);
  let stop = await dbg.next(); // runs "searchPapers", the only step of that branch
  if (stop.kind === 'step') {
    lines.push(`reason=${stop.reason} ended=${JSON.stringify(stop.ended?.frame)} now at ${JSON.stringify(stop.frame)} next=${stop.next}`);
  }

  stop = await dbg.continueAll(); // release the branch that still waits
  lines.push(stop.kind === 'end' ? `end  summary=${JSON.stringify(stop.outcome.state.summary)}` : stop.kind);
  // #endregion fork

  expect(lines[2]).toBe('frame ["papers"]  held  next=searchPapers');
  expect(lines[3]).toBe('reason=branch-end ended=["papers"] now at ["web"] next=searchWeb');
  expect(lines[4]).toContain('web pages about tea + papers about tea');
  saveOutput(import.meta.url, 'fork', lines.join('\n'));
});
