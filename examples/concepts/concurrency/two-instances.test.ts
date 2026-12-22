import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { main } from './two-instances.ts';

test('what two instances on one session do, with and without claims', async () => {
  const output = await captureOutput(main);
  const section = (title: string) => output.split(`${title}:\n`)[1]!.split(/\n(?=\S)/)[0]!;

  // No claims: both ran, the slower one could not save, and its work is lost.
  const none = section('without claims');
  expect(none).toContain('A: signal done');
  expect(none).toContain('B: signal done');
  expect(none).toContain('store errors: B: ConcurrentModificationError (persist)');
  expect(none).toContain('saved: ["A worked"]');

  // Claims: the second instance did not run, and worked later on top of the first.
  const claims = section('with claims');
  expect(claims).toContain('B, while A works: signal $error (SessionBusyError)');
  expect(claims).toContain('B, after A: signal done, log ["A worked","B worked"]');

  // A step longer than the claim: B took over. A's run ended with an error, and saved nothing.
  const lost = section('a long step without keepAlive');
  expect(lost).toContain("B, after A's claim time: signal done");
  expect(lost).toContain('A: signal $error (LeaseExpiredError)');
  expect(lost).toContain('saved: ["B worked"]');

  // keepAlive: A kept its claim, B was refused.
  const kept = section('a long step with keepAlive');
  expect(kept).toContain("B, after A's claim time: signal $error (SessionBusyError)");
  expect(kept).toContain('saved: ["A worked"]');
  saveOutput(import.meta.url, 'two-instances', output);
  // One file for each part, so a page can show a part next to the text about it.
  saveOutput(import.meta.url, 'without-claims', `without claims:\n${none.trimEnd()}\n`);
  saveOutput(import.meta.url, 'with-claims', `with claims:\n${claims.trimEnd()}\n`);
  saveOutput(import.meta.url, 'without-keep-alive', `a long step without keepAlive:\n${lost.trimEnd()}\n`);
  saveOutput(import.meta.url, 'with-keep-alive', `a long step with keepAlive:\n${kept.trimEnd()}\n`);
});
