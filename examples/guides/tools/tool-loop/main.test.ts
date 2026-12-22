import { expect, test, vi } from 'vitest';
import { captureOutput } from '../../../_shared/capture.ts';
import { callTools, say, scripted } from '../../../_shared/scripted.ts';

const model = scripted([callTools([{ name: 'get_weather', input: { city: 'Hanoi' } }]), say('It is raining in Hanoi.')]);

vi.mock('./pick-model.ts', () => ({ pickModel: async () => model }));

test('the program asks the picked model one question and prints the conversation', async () => {
  const output = await captureOutput(() => import('./main.ts'));

  expect(model.lastMessages[0]).toEqual({ role: 'user', content: 'Is it raining in Hanoi or in Lisbon?' });
  expect(output).toContain('signal: answer, model calls: 2');
  expect(output).toContain('call-1 -> Rain, 24°C');
  expect(output).toContain('assistant It is raining in Hanoi.');
});
