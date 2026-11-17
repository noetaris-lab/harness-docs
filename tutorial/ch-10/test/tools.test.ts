import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { createTools } from '../src/tools.ts';
import { copyOfProject } from './support.ts';

const tools = createTools(fileURLToPath(new URL('./fixtures/project', import.meta.url)));

test('list_files lists a directory, folders marked with a slash', async () => {
  expect(await tools.run('list_files', { path: '.' })).toBe('README.md\npackage.json\nshots/\nsrc/');
  expect(await tools.run('list_files', { path: 'src' })).toBe('cart.ts\ndiscount.ts');
});

test('read_file returns the content with line numbers', async () => {
  const text = await tools.run('read_file', { path: 'src/discount.ts' });
  expect(text.split('\n')[0]).toBe('1: const COUPONS: Record<string, number> = {');
});

test('grep finds a text in every file', async () => {
  expect(await tools.run('grep', { text: 'applyDiscount' })).toBe(
    [
      "src/cart.ts:1: import { applyDiscount } from './discount.ts';",
      'src/cart.ts:14: return applyDiscount(sum, coupon);',
      'src/discount.ts:6: export function applyDiscount(amount: number, coupon?: string): number {',
    ].join('\n'),
  );
  expect(await tools.run('grep', { text: 'no such text anywhere' })).toBe('no matches');
});

test('rejects paths outside the project and unknown tools', async () => {
  await expect(tools.run('read_file', { path: '../x' })).rejects.toThrow('path is outside the project');
  await expect(tools.run('read_file', {})).rejects.toThrow('path must be a string');
  await expect(tools.run('delete_everything', {})).rejects.toThrow('unknown tool: delete_everything');
});

test('edit_file replaces a text that appears exactly once', async () => {
  const root = copyOfProject();
  const writable = createTools(root);

  expect(
    await writable.run('edit_file', { path: 'src/discount.ts', old_text: 'VIP20: 0.2', new_text: 'VIP20: 0.25' }),
  ).toBe('edited src/discount.ts');
  expect(readFileSync(join(root, 'src/discount.ts'), 'utf8')).toContain('VIP20: 0.25,');

  await expect(
    writable.run('edit_file', { path: 'src/discount.ts', old_text: 'coupon', new_text: 'code' }),
  ).rejects.toThrow('old_text appears 3 times');
  await expect(
    writable.run('edit_file', { path: 'src/discount.ts', old_text: 'missing', new_text: 'x' }),
  ).rejects.toThrow('old_text was not found');
});

test('edit_file inserts new_text as it is, also when it contains $', async () => {
  const root = copyOfProject();
  const writable = createTools(root);

  await writable.run('edit_file', { path: 'README.md', old_text: '# shop', new_text: "# $& costs $1" });

  expect(readFileSync(join(root, 'README.md'), 'utf8').split('\n')[0]).toBe('# $& costs $1');
});

test('write_file creates a file and its folders, inside the project only', async () => {
  const root = copyOfProject();
  const writable = createTools(root);

  expect(await writable.run('write_file', { path: 'docs/notes/a.md', content: 'hello' })).toBe(
    'wrote docs/notes/a.md',
  );
  expect(readFileSync(join(root, 'docs/notes/a.md'), 'utf8')).toBe('hello');
  await expect(writable.run('write_file', { path: '../escape.txt', content: 'x' })).rejects.toThrow(
    'path is outside the project',
  );
});
