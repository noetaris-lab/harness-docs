import { expect, test, vi } from 'vitest';
import { captureOutput, saveOutput } from '../_shared/capture.ts';
import { say, scripted } from '../_shared/scripted.ts';

const model = scripted([
  say('An agent harness is the code around a model that runs the loop, keeps the state and decides the next step.'),
]);

vi.mock('./pick-model.ts', () => ({ pickModel: async () => model }));

test('the first agent sends the question to the model and prints the answer', async () => {
  const output = await captureOutput(() => import('./first-agent.ts'));

  expect(model.lastMessages).toEqual([{ role: 'user', content: 'What is an agent harness?' }]);
  expect(model.lastOptions.system).toBe('You are a helpful assistant. Answer in one sentence.');
  expect(model.lastOptions.signal).toBeInstanceOf(AbortSignal);
  expect(output).toBe(
    'signal: done\nAn agent harness is the code around a model that runs the loop, keeps the state and decides the next step.\n',
  );
  saveOutput(import.meta.url, 'first-agent', output);
});
