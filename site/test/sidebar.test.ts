import { expect, test } from 'vitest';
import { prune, tree } from '../sidebar.mjs';

function slugs(items: any[]): string[] {
  return items.flatMap((item) => (typeof item === 'string' ? [item] : slugs(item.items)));
}

test('lists only pages that exist and drops empty groups', () => {
  const result = prune(tree, (slug: string) => slug === 'index' || slug === 'tutorial/ch-02');
  expect(result).toEqual([
    { label: 'Introduction', items: [{ slug: '' }], collapsed: false },
    {
      label: 'Tutorial: build a coding agent',
      collapsed: false,
      items: [
        {
          label: 'Part I — Coding agent on the CLI',
          items: [{ slug: 'tutorial/ch-02' }],
          collapsed: false,
        },
      ],
    },
  ]);
});

test('the page tree has no duplicate slug and no test page', () => {
  const all = slugs(tree);
  expect(new Set(all).size).toBe(all.length);
  expect(all.filter((slug) => slug.startsWith('dev/'))).toEqual([]);
});
