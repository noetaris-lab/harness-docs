import { expect, test } from 'vitest';
import { findRootPathLinks } from '../../scripts/check-links.mjs';

test('finds root path links in page text', () => {
  const source = [
    'See [the loop](/concepts/the-loop/) and <a href="/guides/x/">x</a>.',
    'Relative is fine: [state](../state/), [home](./), [ext](https://example.com/a).',
  ].join('\n');
  expect(findRootPathLinks(source)).toEqual(['/concepts/the-loop/', '/guides/x/']);
});

test('ignores links inside code', () => {
  const source = ['```md', '[a](/in-code/)', '```', 'and `[b](/inline/)` too'].join('\n');
  expect(findRootPathLinks(source)).toEqual([]);
});
