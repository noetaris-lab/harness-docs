import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { pausedRequests, turns } from './requests.ts';

test('a request id makes a turn run once', async () => {
  const output = await captureOutput(turns);
  const lines = output.trim().split('\n');

  expect(lines[0]).toMatch(/step ran: 1x {2}messages: 2/);
  expect(lines[1]).toMatch(/step ran: 1x {2}messages: 4/);
  expect(lines[2]).toMatch(/step ran: 1x {2}messages: 2/);
  expect(lines[3]).toMatch(/step ran: 0x {2}messages: 2/);
  expect(lines[4]).toMatch(/step ran: 1x {2}messages: 4/);
  // The late repeat returns the outcome of m-1 as it was, not the newest state.
  expect(lines[5]).toMatch(/step ran: 0x {2}messages: 2/);
  saveOutput(import.meta.url, 'turns', output);
});

test('a repeat of a paused or failed request does the right thing', async () => {
  const output = await captureOutput(pausedRequests);
  const lines = output.trim().split('\n');

  expect(lines[0]).toMatch(/signal: \$interrupt +step ran: 1x/);
  expect(lines[1]).toMatch(/signal: \$interrupt +step ran: 0x/);
  expect(lines[2]).toMatch(/signal: \$error +step ran: 0x/);
  expect(lines[3]).toContain('SessionPendingInterruptError');
  expect(lines[4]).toMatch(/signal: replied +step ran: 0x {2}messages: 2/);
  expect(lines[5]).toMatch(/signal: \$error +step ran: 1x {2}messages: 1/);
  // The repeat ran the step again, and the message was not merged a second time.
  expect(lines[6]).toMatch(/signal: replied +step ran: 1x {2}messages: 2/);
  saveOutput(import.meta.url, 'paused', output);
});
