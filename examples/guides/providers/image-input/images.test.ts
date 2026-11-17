import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ContentBlock } from '@noetaris/harness-types';
import { expect, test } from 'vitest';
import { say, scripted } from '../../../_shared/scripted.ts';
import { describeImage, imageBlock, toModelMessage } from './images.ts';

// The screenshot of the tutorial's sample project.
const shot = fileURLToPath(new URL('../../../../tutorial/ch-07/test/fixtures/project/shots/cart-total.png', import.meta.url));

test('an image file becomes a block with base64 data and a media type', async () => {
  const block = await imageBlock(shot);

  expect(block.mediaType).toBe('image/png');
  expect(block.data).toBe(readFileSync(shot).toString('base64'));
  expect(block.data.startsWith('data:')).toBe(false);
  await expect(imageBlock('notes.txt')).rejects.toThrow('not a supported image type: notes.txt');
});

test('the model gets the question and the image in one user message', async () => {
  const model = scripted([say('A cart with a total of $16.00.')]);

  expect(await describeImage(model, shot, 'What does this screenshot show?')).toBe('A cart with a total of $16.00.');

  const content = model.lastMessages[0]?.content as ContentBlock[];
  expect(content.map((block) => block.type)).toEqual(['text', 'image']);
});

test('a stored message with paths becomes a model message with image blocks', async () => {
  const message = await toModelMessage({ role: 'user', text: 'Compare these.', imagePaths: [shot, shot] });

  expect((message.content as ContentBlock[]).map((block) => block.type)).toEqual(['text', 'image', 'image']);
});
