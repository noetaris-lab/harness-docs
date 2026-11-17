import { MockObserver } from '@noetaris/harness-testing';
import type { Message } from '@noetaris/harness-types';
import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { callTools, say, scripted } from '../../../_shared/scripted.ts';
import { createToolAgent, MAX_ROUNDS, weatherTools } from './tool-loop.ts';

const question = { messages: [{ role: 'user', content: 'Is it raining in Hanoi or in Lisbon?' }] };

test('the loop runs the tools the model asks for, then returns its answer', async () => {
  const model = scripted([
    // Two calls in one message: they run at the same time.
    callTools([
      { name: 'get_weather', input: { city: 'Hanoi' } },
      { name: 'get_weather', input: { city: 'Lisbon' } },
    ]),
    say('It is raining in Hanoi. Lisbon is sunny.'),
  ]);

  const outcome = await createToolAgent(model, weatherTools).run(question, {});

  const messages = outcome.state.messages as Message[];
  const output = await captureOutput(() => {
    console.log(`signal: ${outcome.signal}, model calls: ${outcome.state.rounds}`);
    for (const message of messages) {
      const text =
        message.role === 'assistant' && message.toolCalls
          ? message.toolCalls.map((call) => `${call.name}(${JSON.stringify(call.input)})`).join(', ')
          : message.role === 'tool'
            ? `${message.toolCallId} -> ${message.content}`
            : String(message.content);
      console.log(`${message.role.padEnd(9)} ${text}`);
    }
  });
  expect(outcome.signal).toBe('answer');
  expect(messages.map((message) => message.role)).toEqual(['user', 'assistant', 'tool', 'tool', 'assistant']);
  expect(output).toContain('call-1 -> Rain, 24°C');
  expect(output).toContain('call-2 -> Sun, 18°C');
  saveOutput(import.meta.url, 'tool-loop', output);
});

test('a tool that fails, and a tool that does not exist, go back to the model as text', async () => {
  const model = scripted([
    callTools([
      { name: 'get_weather', input: {} },
      { name: 'get_time', input: {} },
    ]),
    say('I could not find that out.'),
  ]);

  const outcome = await createToolAgent(model, weatherTools).run(question, {});

  expect(outcome.signal).toBe('answer');
  const results = (outcome.state.messages as Message[]).filter((message) => message.role === 'tool');
  expect(results.map((message) => message.content)).toEqual(['Error: city is missing', 'Error: unknown tool: get_time']);
});

test('a model that never stops asking for tools is cut off', async () => {
  const model = scripted([callTools([{ name: 'get_weather', input: { city: 'Hanoi' } }])]);

  const outcome = await createToolAgent(model, weatherTools).run(question, {});

  expect(outcome.signal).toBe('too_many_rounds');
  expect(outcome.state.rounds).toBe(MAX_ROUNDS);
});

test('each tool call is reported to observers', async () => {
  const model = scripted([callTools([{ name: 'get_weather', input: { city: 'Hanoi' } }]), say('Rain.')]);
  const observer = new MockObserver();

  await createToolAgent(model, weatherTools).run(question, { observer });

  expect(observer.events('tool.call')).toEqual([{ toolName: 'get_weather', toolCallId: 'call-1' }]);
  expect(observer.events('tool.result')).toEqual([expect.objectContaining({ toolName: 'get_weather', toolCallId: 'call-1' })]);
});
