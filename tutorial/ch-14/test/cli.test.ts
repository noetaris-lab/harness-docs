import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MockOllama } from '@noetaris/harness-ollama';
import { loadPlayback } from '@noetaris/harness-recorder';
import { beforeAll, expect, test } from 'vitest';
import { schema } from '../src/agent.ts';
import { chat } from '../src/chat.ts';
import { createSessionStore, createTraceStore } from '../src/sessions.ts';
import { badRun, copyOfProject, saveTranscript, scriptedTerminal } from './support.ts';

const chapter = fileURLToPath(new URL('..', import.meta.url));
const config = 'test/fixtures/cli/harness.config.ts';

/** Runs the real `harness` command line tool in the chapter folder and returns what it printed. */
function harness(root: string, args: string[], commands: string[] = []): string {
  const output = execFileSync('pnpm', ['-s', 'exec', 'harness', ...args], {
    cwd: chapter,
    input: commands.map((line) => `${line}\n`).join(''),
    env: { ...process.env, CODING_AGENT_PROJECT: root },
    encoding: 'utf8',
  });
  // Run ids and durations differ on every run. Give them fixed values.
  const ids = new Map<string, string>();
  return output
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (id) => {
      if (!ids.has(id)) ids.set(id, `<run ${ids.size + 1}>`);
      return ids.get(id)!;
    })
    .replace(/\b\d+ms\b/g, '1ms');
}

let root: string;

// One recorded session for all tests: the turn that goes wrong, run through the chat.
beforeAll(async () => {
  root = copyOfProject();
  const terminal = scriptedTerminal(['Fix the cart total.', 'y']);
  await chat(terminal, new MockOllama(badRun()), root, 'bad-run');
  saveTranscript('bad-run', terminal.transcript);
}, 30_000);

test('the bad run looks fine in the chat: the agent says it fixed the bug', () => {
  expect(readFileSync(join(chapter, 'test/bad-run.out.txt'), 'utf8')).toContain('Fixed.');
  // But the file did not change.
  expect(readFileSync(join(root, 'src/cart.ts'), 'utf8')).toContain('sum += item.price;');
});

test('every step of the session was recorded', async () => {
  const playback = await loadPlayback({
    traceStore: createTraceStore(root),
    sessionStore: createSessionStore(root),
    agentId: 'coding-agent',
    sessionId: 'bad-run',
    schema,
  });

  expect(playback.steps.map((step) => `${(step.branchPath ?? []).join('/')}${step.step}:${step.outcome}`)).toEqual([
    'think:ok',
    'action:interrupt',
    'action:ok',
    'helper1ask1:ok',
    'helper2ask2:ok',
    'helper3ask3:ok',
    'delegate:ok',
    'collect:ok',
    'think:ok',
  ]);
  // The state after the second run of action has the tool's error.
  const after = playback.stateAt(2).after;
  expect(after.known && JSON.stringify(after.values.messages)).toContain('old_text was not found');
});

test('harness inspect says the config is ready for debug and playback', () => {
  const output = harness(root, ['inspect', config]);

  expect(output).toContain('agent: coding-agent');
  expect(output).toContain('debug: ready');
  expect(output).toContain('playback: ready');
  saveTranscript('inspect', output);
}, 30_000);

test('harness playback shows the steps and the update that explains the bad run', () => {
  const output = harness(root, ['playback', config, '--session', 'bad-run'], [
    'steps',
    'goto action',
    'goto action',
    'update',
  ]);

  expect(output).toContain('2 runs, 9 steps');
  expect(output).toMatch(/1 {2}action +interrupt/);
  expect(output).toContain('Error: old_text was not found in the file.');
  saveTranscript('playback', output);
}, 30_000);

test('harness debug runs a turn step by step and stops at a breakpoint', () => {
  const output = harness(
    root,
    ['debug', config, '--session', 'debug-1', '--input', '{"messages":[{"role":"user","content":"Fix the cart total."}]}'],
    ['break action', 'c', 'update', 'c', 'answer true', 'c'],
  );

  expect(output).toContain('stopped: breakpoint');
  expect(output).toContain('"old_text": "sum = sum + item.price"');
  expect(output).toContain('stopped: interrupt');
  expect(output).toContain('ended: answer');
  saveTranscript('debug', output);
}, 30_000);

test('a debug run is recorded too, and can be played back', () => {
  harness(root, ['debug', config, '--session', 'debug-2', '--input', '{"messages":[{"role":"user","content":"hi"}]}'], ['c']);

  const output = harness(root, ['playback', config, '--session', 'debug-2'], ['runs']);

  expect(output).toContain('session debug-2  agent coding-agent');
}, 60_000);
