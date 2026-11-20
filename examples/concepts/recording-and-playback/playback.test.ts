import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { main } from './playback.ts';

test('a recorded session is played back with the state after every step', async () => {
  const output = await captureOutput(main);
  const [recorded, rest] = output.split("level 'trace':\n") as [string, string];
  const [traced, stopped] = rest.split('a stopped step:\n') as [string, string];

  expect(recorded).toContain('2 runs, 4 step attempts');
  expect(recorded).toContain('state after: {"notes":["collected 3 items"],"approved":false}');
  expect(recorded).toMatch(/#2 approve +ok, again after #1/);
  expect(recorded).toContain('"notes":["collected 3 items","published"],"approved":true}');
  // At level trace the path is there, and the state is not.
  expect(traced).toContain('2 runs, 4 step attempts');
  expect(traced).toContain('state after: unknown (trace-level)');
  // A step cut by a stop runs again in the next run, and playback links the two attempts.
  expect(stopped).toContain('2 runs, 2 step attempts');
  expect(stopped).toMatch(/#0 fetch +stopped /);
  expect(stopped).toMatch(/#1 fetch +ok, again after #0 +state after: \{"notes":\["fetched"\],"approved":false\}/);
  saveOutput(import.meta.url, 'playback', output);
});
