import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgent, createHarness } from '@noetaris/harness';
import { createRecorder, loadPlayback } from '@noetaris/harness-recorder';
import { InMemorySessionStore } from '@noetaris/harness-store';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { saveOutput } from '../../../_shared/capture.ts';
import { createOrders, describe, findFirstBadStep, loadOrderPlayback, MapTraceStore, schema } from './recording.ts';

let dir: string;
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'docs-recording-'))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test('a recorded session is played back from files, and the bad step is found', async () => {
  const { agent, recorder } = createOrders(dir, 'v1');

  // #region run
  await agent.run({ items: ['tea', 'cup', 'pot'] }, { sessionId: 'debug-order-7' });
  await agent.resume(true, 'debug-order-7', 'charge');
  // Records are written in the background. Wait for them before you read.
  await recorder.flush();
  // #endregion run

  // #region load
  // A new set of store objects, as another process would have. `loadPlayback` is async.
  const playback = await loadOrderPlayback(dir, 'debug-order-7', 'v1');
  const lines = describe(playback);
  // #endregion load

  // #region find-use
  const bad = findFirstBadStep(playback, (state) => (state.total as number) < 0);
  const found = `first step that left a negative total: ${bad?.index} ${bad?.step}`;
  // #endregion find-use

  expect(playback.runs).toHaveLength(2);
  expect(bad?.step).toBe('discount');
  expect(playback.warnings).toEqual([]);
  expect(readdirSync(join(dir, 'traces', 'orders'))).toHaveLength(1);
  saveOutput(import.meta.url, 'playback', lines.join('\n'));
  saveOutput(import.meta.url, 'find', found);
});

test('a session recorded at trace level shows the path, not the state', async () => {
  const { agent, recorder } = createOrders(dir, 'v1');
  await agent.run({ items: ['tea'] }, { sessionId: 'order-8' });
  await recorder.flush();

  const playback = await loadOrderPlayback(dir, 'order-8', 'v1');

  expect(playback.steps.map((step) => step.step)).toEqual(['price', 'discount', 'confirm']);
  expect(playback.stateAt(0).after).toEqual({ known: false, reason: 'trace-level' });
  saveOutput(import.meta.url, 'trace-level', describe(playback).join('\n'));
});

test('playback with another code version warns', async () => {
  const { agent, recorder } = createOrders(dir, 'v1');
  await agent.run({ items: ['tea'] }, { sessionId: 'debug-order-9' });
  await recorder.flush();

  const playback = await loadOrderPlayback(dir, 'debug-order-9', 'v2');

  expect(playback.warnings.map((warning) => warning.kind)).toEqual(['version-mismatch']);
});

test('a trace store of your own works with the recorder and with playback', async () => {
  const traces = new MapTraceStore();
  const sessions = new InMemorySessionStore();
  const recorder = createRecorder(traces, { level: 'record' });
  const harness = createHarness()(schema)
    .store({ session: sessions })
    .loop((l) => l.start().step('add', { run: () => ({ items: ['tea'] }), route: () => 'done' }).on('done').end());
  await createAgent('tiny', harness, {}, { observer: recorder }).run({}, { sessionId: 's' });
  await recorder.flush();

  const playback = await loadPlayback({ traceStore: traces, sessionStore: sessions, agentId: 'tiny', sessionId: 's', schema });

  expect(playback.stateAt(0).after).toMatchObject({ known: true, values: { items: ['tea'] } });
});
