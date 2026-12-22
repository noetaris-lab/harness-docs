import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { main as fields } from './fields.ts';
import { main as frameworkFields } from './framework-fields.ts';

test('updates and turn inputs are merged field by field', async () => {
  const output = await captureOutput(fields);

  expect(output).toBe(
    [
      'after turn 1: {"notes":["session opened","from the input","first ran","second saw 3 note"],"highest":5,"status":"done","owner":"ana"}',
      'after turn 2: {"notes":["session opened","from the input","first ran","second saw 3 note","second turn","first ran","second saw 6 note"],"highest":9,"status":"done","owner":"ana"}',
      '',
    ].join('\n'),
  );
  saveOutput(import.meta.url, 'fields', output);
});

test('framework fields are read by steps and written by the harness only', async () => {
  const output = await captureOutput(frameworkFields);

  expect(output).toContain('signal: recovered');
  expect(output).toContain('log: ["recovered from: the disk is full"]');
  // The error step returned an answer for `$interruptResponses`. The harness dropped that key.
  expect(output).toContain('$interruptResponses in the outcome: {}');
  expect(output).toContain('$error in the outcome: null');
  saveOutput(import.meta.url, 'framework-fields', output);
});
