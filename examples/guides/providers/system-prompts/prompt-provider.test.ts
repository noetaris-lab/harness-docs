import { expect, test } from 'vitest';
import { say, scripted } from '../../../_shared/scripted.ts';
import { createAgents } from './prompt-provider.ts';

test('each agent sends its own system prompt', async () => {
  const model = scripted([say('ok')]);
  const { support, sales } = createAgents(model);
  const input = { messages: [{ role: 'user' as const, content: 'Hello' }] };

  await support.run(input, {});
  expect(model.lastOptions.system).toBe('You are a support assistant for a bike shop.');

  await sales.run(input, {});
  expect(model.lastOptions.system).toBe('You help customers choose a bike.');
});
