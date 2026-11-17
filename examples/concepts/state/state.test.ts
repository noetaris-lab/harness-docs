import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { main as fields } from './fields.ts';
import { main as frameworkFields } from './framework-fields.ts';

test('updates and turn inputs are merged field by field', async () => {
  const output = await captureOutput(fields);

  expect(output).toBe(
    [
      'after turn 1: {"notes":["from the input","first ran","second saw 2 note"],"highest":5,"status":"done","owner":"ana"}',
      'after turn 2: {"notes":["from the input","first ran","second saw 2 note","second turn","first ran","second saw 5 note"],"highest":9,"status":"done","owner":"ana"}',
      '',
    ].join('\n'),
  );
  saveOutput(import.meta.url, 'fields', output);
});

test('framework fields are read by steps and written by the harness only', async () => {
  const output = await captureOutput(frameworkFields);

  expect(output).toContain('signal: recovered');
  expect(output).toContain('log: ["recovered from: the disk is full"]');
  saveOutput(import.meta.url, 'framework-fields', output);
});
