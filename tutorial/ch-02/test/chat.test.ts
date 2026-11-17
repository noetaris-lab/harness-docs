import { fileURLToPath } from 'node:url';
import { MockOllama } from '@noetaris/harness-ollama';
import { expect, test } from 'vitest';
import { chat } from '../src/chat.ts';
import { saveTranscript, say, scriptedTerminal, useTools } from './support.ts';

const project = fileURLToPath(new URL('./fixtures/project', import.meta.url));

test('reads the project with tools before it answers', async () => {
  const model = new MockOllama([
    useTools({ name: 'grep', input: { text: 'function total' } }),
    useTools({ name: 'read_file', input: { path: 'src/cart.ts' } }),
    say('`total` in src/cart.ts adds `item.price` once per item. It ignores `item.quantity` (line 12).'),
  ]);
  const terminal = scriptedTerminal(['Why is the cart total wrong when I buy two of the same item?']);

  await chat(terminal, model, project);

  expect(terminal.transcript).toContain('[tool] grep {"text":"function total"}');
  expect(terminal.transcript).toContain('[tool] read_file {"path":"src/cart.ts"}');
  expect(terminal.transcript).toContain('It ignores `item.quantity`');

  // The last model call sees every tool call next to its result.
  expect(model.lastMessages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'assistant', 'tool']);
  expect(model.lastMessages[2]).toEqual({
    role: 'tool',
    toolCallId: 'call-1',
    content: 'src/cart.ts:9: export function total(items: Item[], coupon?: string): number {',
  });
  expect(model.lastMessages[4]).toMatchObject({ role: 'tool', toolCallId: 'call-2' });
  expect((model.lastMessages[4] as { content: string }).content).toContain('12:     sum += item.price;');
  saveTranscript('chat', terminal.transcript);
});

test('offers the tool definitions to the model', async () => {
  const model = new MockOllama(say('ok'));

  await chat(scriptedTerminal(['hello']), model, project);

  expect(model.lastOptions.tools?.map((tool) => tool.name)).toEqual(['list_files', 'read_file', 'grep']);
});

test('tells the model when a tool fails, and the run goes on', async () => {
  const model = new MockOllama([
    useTools({ name: 'read_file', input: { path: '../../../secret.txt' } }),
    say('I cannot read files outside the project.'),
  ]);
  const terminal = scriptedTerminal(['Read ../../../secret.txt']);

  await chat(terminal, model, project);

  expect(model.lastMessages.at(-1)).toMatchObject({
    role: 'tool',
    content: 'Error: path is outside the project: ../../../secret.txt',
  });
  expect(terminal.transcript).toContain('I cannot read files outside the project.');
});

test('keeps the conversation, tool calls included, for the next question', async () => {
  const model = new MockOllama([
    useTools({ name: 'list_files', input: { path: '.' } }),
    say('The project has a README, a package.json and a src folder.'),
    say('You asked what is in the project.'),
  ]);

  await chat(scriptedTerminal(['What is in this project?', 'What did I just ask?']), model, project);

  expect(model.lastMessages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'assistant', 'user']);
  expect(model.lastMessages[2]).toMatchObject({ content: 'README.md\npackage.json\nsrc/' });
});
