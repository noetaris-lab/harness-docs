import type { Observer } from '@noetaris/harness';
import { expect, test } from 'vitest';
import { saveOutput } from '../../_shared/capture.ts';
import { callTools, say, scripted } from '../../_shared/scripted.ts';
import { createToolAgent, weatherTools } from '../../guides/tools/tool-loop/tool-loop.ts';

test('which events an observer and the listeners of a run get', async () => {
  const model = scripted([callTools([{ name: 'get_weather', input: { city: 'Hanoi' } }]), say('Yes.')]);
  const toObserver: string[] = [];
  const toListeners: string[] = [];
  const observer: Observer = {
    onEvent: (ctx, type, payload) => void toObserver.push(`${ctx.stepName.padEnd(6)} ${type.padEnd(13)} ${Object.keys(payload as object).join(', ')}`),
  };
  const listen = (name: string) => () => void toListeners.push(name);

  await createToolAgent(model, weatherTools).run(
    { messages: [{ role: 'user', content: 'Is it raining in Hanoi?' }] },
    {
      observer,
      listeners: {
        'llm.request': listen('llm.request'),
        'llm.response': listen('llm.response'),
        'tool.call': listen('tool.call'),
        'tool.result': listen('tool.result'),
      },
    },
  );

  expect(toObserver.map((line) => line.split(/\s+/)[1])).toEqual(['llm.request', 'llm.response', 'tool.call', 'tool.result', 'llm.request', 'llm.response']);
  saveOutput(import.meta.url, 'events', ['observer.onEvent (step, event, payload keys):', ...toObserver.map((line) => `  ${line}`), '', `listeners: ${toListeners.join(', ') || 'none'}`].join('\n'));
});

test('a listener that throws does not fail the step: the error goes to onObserverError', async () => {
  const model = scripted([callTools([{ name: 'get_weather', input: { city: 'Hanoi' } }]), say('Yes.')]);
  const reported: string[] = [];

  const outcome = await createToolAgent(model, weatherTools).run(
    { messages: [{ role: 'user', content: 'Is it raining in Hanoi?' }] },
    {
      listeners: {
        'tool.call': () => {
          throw new Error('display broke');
        },
      },
      onObserverError: (error: unknown, context: { hookName: string; eventName?: string }) => {
        reported.push(`${context.hookName} ${context.eventName}: ${(error as Error).message}`);
      },
    },
  );

  expect(outcome.signal).not.toBe('$error');
  expect(JSON.stringify(outcome.state)).not.toContain('display broke');
  expect(reported).toEqual(['listener tool.call: display broke']);
});
