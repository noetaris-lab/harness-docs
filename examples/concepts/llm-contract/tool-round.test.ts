import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { callTools, say, scripted } from '../../_shared/scripted.ts';
import { askWeather, describeContent } from './tool-round.ts';

test('a tool round is two calls with the tool call and its result in between', async () => {
  const model = scripted([
    callTools([{ name: 'get_weather', input: { city: 'Hanoi' } }], '', { inputTokens: 85, outputTokens: 12 }),
    say('Yes, take an umbrella: it is raining in Hanoi.', { inputTokens: 112, outputTokens: 14 }),
  ]);

  const output = await captureOutput(() => askWeather(model));

  expect(model.lastMessages).toEqual([
    { role: 'user', content: 'Do I need an umbrella in Hanoi?' },
    { role: 'assistant', content: '', toolCalls: [{ id: 'call-1', name: 'get_weather', input: { city: 'Hanoi' } }] },
    { role: 'tool', toolCallId: 'call-1', content: 'Rain, 24°C in Hanoi' },
  ]);
  expect(model.lastOptions.system).toBe('You are a weather assistant. Use the tool, then answer in one sentence.');
  expect(model.lastOptions.tools?.[0]?.name).toBe('get_weather');
  expect(output).toContain('call 1: stopReason=tool_use');
  expect(output).toContain('call 2: stopReason=end');
  saveOutput(import.meta.url, 'tool-round', output);
});

test('user content is a string or a list of blocks', async () => {
  const output = await captureOutput(describeContent);

  expect(output).toBe('text\ntext + image\n');
  saveOutput(import.meta.url, 'blocks', output);
});
