import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MockOllama } from '@noetaris/harness-ollama';
import type { ContentBlock } from '@noetaris/harness-types';
import { expect, test } from 'vitest';
import { chat } from '../src/chat.ts';
import { createImageStore, splitAttachments } from '../src/images.ts';
import { copyOfProject, saveTranscript, say, scriptedTerminal, useTools } from './support.ts';

const shot = 'shots/cart-total.png';

test('finds image attachments in a line', () => {
  expect(splitAttachments(`The total is wrong @${shot} please look`)).toEqual({
    text: 'The total is wrong please look',
    paths: [shot],
  });
  expect(splitAttachments('@a.PNG and @b.jpeg')).toEqual({ text: 'and', paths: ['a.PNG', 'b.jpeg'] });
  // Not images, and not attachments.
  expect(splitAttachments('mail me@example.com about @src/cart.ts')).toEqual({
    text: 'mail me@example.com about @src/cart.ts',
    paths: [],
  });
});

test('stores an image once and returns a pointer to it', () => {
  const root = copyOfProject();
  const images = createImageStore(root);

  const first = images.save(shot);
  const second = images.save(shot);

  expect(first).toEqual({ file: expect.stringMatching(/^[0-9a-f]{16}\.png$/), mediaType: 'image/png' });
  expect(second).toEqual(first);
  expect(readdirSync(join(root, '.coding-agent/images'))).toEqual([first.file]);
  expect(() => images.save('README.md')).toThrow('not a supported image type: README.md');
});

test('sends the image bytes to the model, and keeps only a pointer in the session', async () => {
  const root = copyOfProject();
  const base64 = readFileSync(join(root, shot)).toString('base64');
  const model = new MockOllama([
    useTools({ name: 'read_file', input: { path: 'src/cart.ts' } }),
    say('The screenshot shows $16.00 for 2 x $12.00 + $4.00. `total` ignores the quantity (src/cart.ts line 12).'),
  ]);
  const terminal = scriptedTerminal([`The total in the cart is wrong, see @${shot}`]);

  await chat(terminal, model, root, 'session-1');

  // What the model received: text and image blocks.
  const content = model.lastMessages[0]?.content as ContentBlock[];
  expect(content).toEqual([
    { type: 'text', text: 'The total in the cart is wrong, see' },
    { type: 'image', data: base64, mediaType: 'image/png' },
  ]);
  // What the store kept: the pointer, never the bytes.
  const saved = readFileSync(join(root, '.coding-agent/sessions/coding-agent/session-1.jsonl'), 'utf8');
  expect(saved).toContain('"images":[{"file":"');
  expect(saved).not.toContain(base64.slice(0, 200));
  expect(saved.length).toBeLessThan(base64.length);
  expect(terminal.transcript).toContain(`[image] attached ${shot}`);
  saveTranscript('screenshot', terminal.transcript);
});

test('sends the image again in later turns and after a restart', async () => {
  const root = copyOfProject();
  const model = new MockOllama([say('I see a cart with a wrong total.'), say('The total shown is $16.00.')]);

  await chat(scriptedTerminal([`Look at @${shot}`]), model, root, 'session-1');
  await chat(scriptedTerminal(['Which total does it show?']), model, root, 'session-1');

  const first = model.lastMessages[0]?.content as ContentBlock[];
  expect(first.map((block) => block.type)).toEqual(['text', 'image']);
  expect(model.lastMessages.at(-1)).toEqual({ role: 'user', content: 'Which total does it show?' });
});

test('says so when an attachment cannot be read, and runs no turn', async () => {
  const model = new MockOllama(say('ok'));
  const terminal = scriptedTerminal(['Look at @shots/missing.png']);

  await chat(terminal, model, copyOfProject(), 'session-1');

  expect(terminal.transcript).toMatch(/\[image\] ENOENT/);
  expect(model.lastMessages).toEqual([]);
});
