import { fileURLToPath } from 'node:url';
import type { ContentBlock } from '@noetaris/harness-types';
import { expect, test } from 'vitest';
import { say, scripted } from '../../../_shared/scripted.ts';
import { createImageAgent } from './agent.ts';

const shot = fileURLToPath(new URL('../../../../tutorial/ch-07/test/fixtures/project/shots/cart-total.png', import.meta.url));

test('the model gets the image, and the state keeps only its path', async () => {
  const model = scripted([say('A cart with a total of $16.00.')]);

  const outcome = await createImageAgent(model).run(
    { messages: [{ role: 'user', text: 'What does this show?', imagePaths: [shot] }] },
    {},
  );

  const sent = model.lastMessages[0]?.content as ContentBlock[];
  expect(sent.map((block) => block.type)).toEqual(['text', 'image']);
  expect(outcome.state.messages).toEqual([
    { role: 'user', text: 'What does this show?', imagePaths: [shot] },
    { role: 'assistant', content: 'A cart with a total of $16.00.' },
  ]);
});
