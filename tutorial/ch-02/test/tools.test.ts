import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { createTools } from '../src/tools.ts';

const tools = createTools(fileURLToPath(new URL('./fixtures/project', import.meta.url)));

test('list_files lists a directory, folders marked with a slash', async () => {
  expect(await tools.run('list_files', { path: '.' })).toBe('README.md\npackage.json\nsrc/');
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
