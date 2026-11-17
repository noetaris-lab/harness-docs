import { expect, test } from 'vitest';
import { saveOutput } from '../../../_shared/capture.ts';
import { callTools, say, scripted } from '../../../_shared/scripted.ts';
import { askWithProgress, indexWithProgress } from './progress.ts';

test('tool calls and steps are shown while the agent works', async () => {
  const model = scripted([
    callTools([{ name: 'get_weather', input: { city: 'Hanoi' } }]),
    callTools([{ name: 'get_weather', input: {} }]),
    say('It is raining in Hanoi.'),
  ]);
  const lines: string[] = [];

  const answer = await askWithProgress(model, 'Is it raining in Hanoi?', (line) => lines.push(line));

  expect(lines).toEqual([
    'thinking…',
    '  running get_weather…',
    '  get_weather done',
    'thinking…',
    '  running get_weather…',
    // The tool threw: the result event has an error, and the model was told.
    '  get_weather failed',
    'thinking…',
  ]);
  expect(answer).toBe('It is raining in Hanoi.');
  saveOutput(import.meta.url, 'tool-progress', [...lines, answer].join('\n'));
});

test('a step reports its own progress with an event', async () => {
  const lines: string[] = [];

  await indexWithProgress((line) => lines.push(line));

  expect(lines).toEqual(['indexed 1/3: cart.ts', 'indexed 2/3: discount.ts', 'indexed 3/3: README.md']);
  saveOutput(import.meta.url, 'own-events', lines.join('\n'));
});
