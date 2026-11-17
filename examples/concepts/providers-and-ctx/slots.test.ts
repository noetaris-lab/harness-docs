import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { main, mistakes } from './slots.ts';

test('each agent gets its required slot, each run its runtime slot', async () => {
  const output = await captureOutput(main);

  expect(output).toBe(
    [
      'Good morning, Ana! It is 09:00.',
      '(agent formal, session visit-1)',
      'Hi, Binh! It is 09:00.',
      '(agent casual, session visit-2)',
      '',
    ].join('\n'),
  );
  saveOutput(import.meta.url, 'slots', output);
});

test('a slot in the wrong place is an error with a clear message', async () => {
  const output = await captureOutput(mistakes);

  expect(output).toContain('MissingRuntimeSlotError: runtime slot "user" was not provided in agent.run() resources');
  expect(output).toContain('RequiredSlotInRunError: slot "greeting" is a required() slot');
  expect(output).toContain('UnknownRunSlotError: slot "colour" is not a runtime() slot');
  expect(output).toContain('MissingSlotError: required slot "greeting" was not provided in createAgent slots');
  expect(output).not.toContain('no error');
  saveOutput(import.meta.url, 'mistakes', output);
});
