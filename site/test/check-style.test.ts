import { expect, test } from 'vitest';
import { countSentences, longParagraphs } from '../../scripts/check-style.mjs';

test('counts sentences, not dots inside code or links', () => {
  expect(countSentences('One. Two! Three?')).toBe(3);
  expect(countSentences('Call `ctx.model.invoke` once.')).toBe(1);
  expect(countSentences('See [the page](../a.b/c.md) now.')).toBe(1);
});

test('reports only prose paragraphs that are too long', () => {
  const page = [
    '---',
    'title: A. B. C. D. E. F.',
    '---',
    'One. Two. Three. Four.',
    '',
    'One. Two. Three. Four. Five.',
    '',
    '- A list. With. Many. Short. Sentences. Here.',
    '',
    '| A. | B. C. D. E. F. |',
    '',
    '```ts',
    'a.b.c.d.e.f();',
    '```',
  ].join('\n');

  expect(longParagraphs(page)).toEqual([{ sentences: 5, text: 'One. Two. Three. Four. Five.' }]);
});
