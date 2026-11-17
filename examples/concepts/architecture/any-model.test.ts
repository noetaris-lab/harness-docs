import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { main } from './any-model.ts';

test('a hand-written object works as the model of an agent', async () => {
  const output = await captureOutput(main);

  expect(output).toBe('HELLO, HARNESS\n');
  saveOutput(import.meta.url, 'any-model', output);
});

test('the harness package has no dependencies and does not know the LLM types', () => {
  const read = (path: string) =>
    JSON.parse(readFileSync(new URL(`../../node_modules/${path}/package.json`, import.meta.url), 'utf8'));
  const core = read('@noetaris/harness');
  const types = read('@noetaris/harness-types');

  // What the Architecture page says about the packages.
  expect(Object.keys(core.dependencies ?? {})).toEqual([]);
  expect(Object.keys(core.peerDependencies ?? {})).toEqual([]);
  expect(Object.keys(types.dependencies ?? {})).toEqual([]);
  // Adapters depend on both, as peers.
  for (const adapter of ['anthropic', 'openai', 'google', 'ollama']) {
    const peers = Object.keys(read(`@noetaris/harness-${adapter}`).peerDependencies);
    expect(peers).toEqual(expect.arrayContaining(['@noetaris/harness', '@noetaris/harness-types']));
  }
});
