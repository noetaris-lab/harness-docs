import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import { captureOutput, saveOutput, stableIds } from './capture.ts';
import { pickModel } from './pick-model.ts';
import { callTools, say, scripted } from './scripted.ts';

describe('pickModel', () => {
  test('builds the adapter named by HARNESS_PROVIDER', async () => {
    const llm = await pickModel({ HARNESS_PROVIDER: 'ollama', HARNESS_MODEL: 'qwen3:4b' });
    expect(llm.constructor.name).toBe('Ollama');
    expect(typeof llm.invoke).toBe('function');
  });

  test('says what to set when the env is missing', async () => {
    await expect(pickModel({})).rejects.toThrow(/Set HARNESS_PROVIDER and HARNESS_MODEL/);
  });

  test('rejects an unknown provider', async () => {
    await expect(pickModel({ HARNESS_PROVIDER: 'acme', HARNESS_MODEL: 'x' })).rejects.toThrow(
      /Unknown HARNESS_PROVIDER "acme"/,
    );
  });
});

describe('scripted', () => {
  test('answers in order and repeats the last response', async () => {
    const llm = scripted([callTools([{ name: 'read_file', input: { path: 'a.ts' } }]), say('done')]);
    const first = await llm.invoke([{ role: 'user', content: 'hi' }]);
    expect(first.stopReason).toBe('tool_use');
    expect(first.toolCalls).toEqual([{ id: 'call-1', name: 'read_file', input: { path: 'a.ts' } }]);
    expect((await llm.invoke([])).text).toBe('done');
    expect((await llm.invoke([])).text).toBe('done');
  });
});

describe('output capture', () => {
  test('captures console and stdout, then restores them', async () => {
    const log = console.log;
    const text = await captureOutput(async () => {
      console.log('a %s', 'b');
      process.stdout.write('c\n');
    });
    expect(text).toBe('a b\nc\n');
    expect(console.log).toBe(log);
  });

  test('replaces UUIDs with stable names', () => {
    const a = '3f2b8c1e-1111-4222-8333-abcdefabcdef';
    const b = '3f2b8c1e-9999-4222-8333-abcdefabcdef';
    expect(stableIds(`${a} ${b} ${a}`)).toBe('<id-1> <id-2> <id-1>');
  });

  test('writes the output file only when the content changed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'capture-'));
    const url = pathToFileURL(join(dir, 'x.test.ts')).href;
    const file = saveOutput(url, 'run', 'hello');
    expect(readFileSync(file, 'utf8')).toBe('hello\n');
    const before = statSync(file).mtimeMs;
    saveOutput(url, 'run', 'hello\n');
    expect(statSync(file).mtimeMs).toBe(before);
    expect(() => saveOutput(url, 'empty', ' \n')).toThrow(/empty output/);
  });
});
