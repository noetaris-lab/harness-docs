import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { log, main } from './call-sub-agent.ts';

test("a sub agent's question pauses the caller, and the sub agent's work runs once", async () => {
  const output = await captureOutput(main);

  expect(output).toContain('the writer paused: signal $interrupt');
  expect(output).toContain('question: Use the paid archive for "tide pools"?');
  expect(output).toContain('id: article-1:research:paid');
  expect(output).toContain('the writer ended: signal done, draft "Draft based on 3 articles about tide pools"');
  // The caller's step ran twice (it was replayed). The search ran once.
  expect(log.filter((line) => line === 'writer started the step research')).toHaveLength(2);
  expect(log.filter((line) => line.startsWith('researcher searched'))).toEqual(['researcher searched (paid sources)']);
  saveOutput(import.meta.url, 'call-sub-agent', output);
});
