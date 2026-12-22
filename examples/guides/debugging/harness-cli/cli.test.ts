import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { saveOutput } from '../../../_shared/capture.ts';

const here = dirname(fileURLToPath(import.meta.url));
/** The `harness` command of this package, as `pnpm exec harness` finds it. */
const bin = join(here, '../../../node_modules/.bin/harness');
let dir: string;
beforeAll(() => void (dir = mkdtempSync(join(tmpdir(), 'docs-cli-'))));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Runs the real `harness` command in this folder and returns what it printed. */
function harness(args: string[], commands: string[] = [], env: Record<string, string> = { ORDERS_DATA_DIR: dir }): { text: string; code: number } {
  const clean = (text: string) => {
    // Run ids, durations and the temporary folder differ on every run. Give them fixed values.
    const ids = new Map<string, string>();
    return text
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (id) => ids.get(id) ?? (ids.set(id, `<run ${ids.size + 1}>`), ids.get(id)!))
      .replace(/\b\d+ms\b/g, '1ms')
      .replaceAll(here, '/app');
  };
  try {
    const text = execFileSync(bin, args, {
      cwd: here,
      input: commands.map((line) => `${line}\n`).join(''),
      env: { ...process.env, ORDERS_DATA_DIR: '', ...env },
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { text: clean(text), code: 0 };
  } catch (error) {
    const failed = error as { stdout: string; stderr: string; status: number };
    return { text: clean(`${failed.stdout}${failed.stderr}`), code: failed.status };
  }
}

test('inspect reports what the config provides', () => {
  const { text, code } = harness(['inspect']);

  expect(code).toBe(0);
  expect(text).toContain('debug: ready');
  expect(text).toContain('playback: ready');
  saveOutput(import.meta.url, 'inspect', text.trimEnd());
}, 30_000);

test('debug runs the agent step by step from piped commands', () => {
  // The commands the page shows, one for each line.
  const commands = readFileSync(join(here, 'debug-commands.txt'), 'utf8').trim().split('\n');

  const { text, code } = harness(['debug', '--session', 'debug-order-1', '--input', '{"items":["tea","cup","pot"]}'], commands);

  expect(code).toBe(0);
  expect(text).toContain('stopped: breakpoint');
  expect(text).toContain('ended: done');
  saveOutput(import.meta.url, 'debug', text.trimEnd());
}, 30_000);

test('playback opens the session that the debug run recorded', () => {
  const { text, code } = harness(['playback', '--session', 'debug-order-1'], ['steps', 'show 1', 'state diff']);

  expect(code).toBe(0);
  expect(text).toContain('2 runs, 4 steps');
  saveOutput(import.meta.url, 'playback', text.trimEnd());
}, 30_000);

test('a config that cannot load is an error with a message', () => {
  const { text, code } = harness(['inspect'], [], {});

  expect(code).not.toBe(0);
  expect(text).toContain('config factory failed: set ORDERS_DATA_DIR');
  saveOutput(import.meta.url, 'error', text.trimEnd());
}, 30_000);

test('with --json every command prints one JSON object', () => {
  const { text, code } = harness(['playback', '--session', 'debug-order-1', '--json'], ['state after 1 total', 'bogus']);

  const objects = text.trimEnd().split('\n').map((line) => JSON.parse(line) as { type: string });
  // With commands piped in, a command that failed gives exit code 1.
  expect(code).toBe(1);
  expect(objects.map((object) => object.type)).toEqual(['session', 'value', 'error']);
  saveOutput(import.meta.url, 'json', text.trimEnd());
}, 30_000);

test('a session id that exists continues that session', () => {
  const debug = (commands: string[]) => harness(['debug', '--session', 'debug-order-2', '--input', '{"items":["tea"]}'], commands);

  // The first try leaves at the question of "confirm".
  expect(debug(['c', 'quit']).text).toContain('prompt: "Charge 4?"');
  // The session waits for an answer, so a second debug run on it ends at once.
  const waiting = debug(['c']);
  expect(waiting.text).toContain('ended: $error');
  expect(waiting.code).toBe(1);

  // A finished session gets a new turn on its saved state: the items are added to the old ones.
  const finished = harness(['debug', '--session', 'debug-order-1', '--input', '{"items":["tea"]}'], ['c', 'state after items']);
  expect(JSON.parse(finished.text.slice(finished.text.lastIndexOf('[')))).toEqual(['tea', 'cup', 'pot', 'tea']);
}, 30_000);
