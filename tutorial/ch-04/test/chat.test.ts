import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MockOllama } from '@noetaris/harness-ollama';
import { expect, test } from 'vitest';
import { chat } from '../src/chat.ts';
import { MAX_ROUNDS } from '../src/agent.ts';
import { copyOfProject, saveTranscript, say, scriptedTerminal, useTools } from './support.ts';


test('reads the project with tools before it answers', async () => {
  const model = new MockOllama([
    useTools({ name: 'grep', input: { text: 'function total' } }),
    useTools({ name: 'read_file', input: { path: 'src/cart.ts' } }),
    say('`total` in src/cart.ts adds `item.price` once per item. It ignores `item.quantity` (line 12).'),
  ]);
  const terminal = scriptedTerminal(['Why is the cart total wrong when I buy two of the same item?']);

  await chat(terminal, model, copyOfProject());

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
});

test('offers the tool definitions to the model', async () => {
  const model = new MockOllama(say('ok'));

  await chat(scriptedTerminal(['hello']), model, copyOfProject());

  expect(model.lastOptions.tools?.map((tool) => tool.name)).toEqual([
    'list_files',
    'read_file',
    'grep',
    'edit_file',
    'write_file',
  ]);
});

test('tells the model when a tool fails, and the run goes on', async () => {
  const model = new MockOllama([
    useTools({ name: 'read_file', input: { path: '../../../secret.txt' } }),
    say('I cannot read files outside the project.'),
  ]);
  const terminal = scriptedTerminal(['Read ../../../secret.txt']);

  await chat(terminal, model, copyOfProject());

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

  await chat(scriptedTerminal(['What is in this project?', 'What did I just ask?']), model, copyOfProject());

  expect(model.lastMessages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'assistant', 'user']);
  expect(model.lastMessages[2]).toMatchObject({ content: 'README.md\npackage.json\nsrc/' });
});

test('fixes the bug with edit_file and reports the changed file', async () => {
  const root = copyOfProject();
  const model = new MockOllama([
    useTools({ name: 'read_file', input: { path: 'src/cart.ts' } }),
    useTools({
      name: 'edit_file',
      input: {
        path: 'src/cart.ts',
        old_text: 'sum += item.price;',
        new_text: 'sum += item.price * item.quantity;',
      },
    }),
    say('Fixed. `total` now multiplies each price by `item.quantity`.'),
  ]);
  const terminal = scriptedTerminal(['The cart total ignores the quantity. Fix it.']);

  await chat(terminal, model, root);

  expect(readFileSync(join(root, 'src/cart.ts'), 'utf8')).toContain('sum += item.price * item.quantity;');
  expect(terminal.transcript).toContain('[changed] src/cart.ts');
});

test('lists each changed file once, also when it was changed twice', async () => {
  const root = copyOfProject();
  const model = new MockOllama([
    useTools(
      { name: 'write_file', input: { path: 'notes/todo.md', content: '# Todo\n' } },
      { name: 'write_file', input: { path: 'notes/todo.md', content: '# Todo\n- test the cart\n' } },
    ),
    useTools({ name: 'edit_file', input: { path: 'README.md', old_text: '# shop', new_text: '# Shop' } }),
    say('Done.'),
  ]);
  const terminal = scriptedTerminal(['Add a todo file and fix the README title.']);

  await chat(terminal, model, root);

  expect(terminal.transcript).toContain('[changed] notes/todo.md, README.md');
  expect(readFileSync(join(root, 'notes/todo.md'), 'utf8')).toBe('# Todo\n- test the cart\n');
});

test('does not count a failed edit as a change', async () => {
  const root = copyOfProject();
  const model = new MockOllama([
    useTools({ name: 'edit_file', input: { path: 'src/cart.ts', old_text: 'not in the file', new_text: 'x' } }),
    say('I could not find that text.'),
  ]);
  const terminal = scriptedTerminal(['Change it.']);

  await chat(terminal, model, root);

  expect(model.lastMessages.at(-1)).toMatchObject({
    role: 'tool',
    content: 'Error: old_text was not found in the file. Read the file and copy the exact text.',
  });
  expect(terminal.transcript).not.toContain('[changed]');
});

test('starts each turn with an empty list of changed files', async () => {
  const root = copyOfProject();
  const model = new MockOllama([
    useTools({ name: 'write_file', input: { path: 'a.txt', content: 'a' } }),
    say('Wrote a.txt.'),
    say('Nothing to change.'),
  ]);
  const terminal = scriptedTerminal(['Write a.txt', 'Anything else to change?']);

  await chat(terminal, model, root);

  expect(terminal.transcript.match(/\[changed\]/g)).toHaveLength(1);
});

test('stops a turn that keeps asking for tools', async () => {
  const model = new MockOllama(useTools({ name: 'list_files', input: { path: '.' } }));
  const terminal = scriptedTerminal(['Loop forever']);

  await chat(terminal, model, copyOfProject());

  expect(terminal.transcript.match(/\[tool\] list_files/g)).toHaveLength(MAX_ROUNDS - 1);
  expect(terminal.transcript).toContain('Stopped: the agent used too many tool rounds.');
});

test('answers the open tool calls when the limit ends a turn, so the next message works', async () => {
  const rounds = Array.from({ length: MAX_ROUNDS }, () => useTools({ name: 'list_files', input: { path: '.' } }));
  const model = new MockOllama([...rounds, say('The project has a README, a package.json and a src folder.')]);
  const terminal = scriptedTerminal(['Loop forever', 'What did you find?']);

  await chat(terminal, model, copyOfProject());

  // The model call of the second message: each tool call is followed by its result.
  const sent = model.lastMessages;
  sent.forEach((message, index) => {
    if (message.role !== 'assistant' || message.toolCalls === undefined) return;
    const results = sent.slice(index + 1, index + 1 + message.toolCalls.length);
    expect(results.map((result) => (result.role === 'tool' ? result.toolCallId : result.role))).toEqual(
      message.toolCalls.map((call) => call.id),
    );
  });
  expect(sent.at(-2)).toMatchObject({ role: 'tool', content: 'Not run: this turn reached its limit of rounds.' });
  expect(sent.at(-1)).toMatchObject({ role: 'user', content: 'What did you find?' });
  expect(terminal.transcript).toContain('The project has a README, a package.json and a src folder.');
});

test('continues a session after the program restarts', async () => {
  const root = copyOfProject();
  const model = new MockOllama([
    useTools({ name: 'read_file', input: { path: 'src/discount.ts' } }),
    say('There are two coupons: WELCOME10 (10%) and VIP20 (20%).'),
    say('VIP20 gives the larger discount: 20%.'),
  ]);

  // First run of the program.
  const first = scriptedTerminal(['Which coupons exist?']);
  await chat(first, model, root, 'session-1');
  // Second run of the program: a new agent and a new store object, same session id.
  const second = scriptedTerminal(['Which one is better for the customer?']);
  await chat(second, model, root, 'session-1');

  expect(first.transcript).toContain('[session] new session session-1');
  expect(second.transcript).toContain('[session] continuing session session-1 (completed)');
  // The model sees the first turn, tool call included, before the new question.
  expect(model.lastMessages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'assistant', 'user']);
  saveTranscript('chat', `${first.transcript}\n--- the program is started again with the same session id ---\n\n${second.transcript}`);
});

test('keeps sessions apart', async () => {
  const root = copyOfProject();
  const model = new MockOllama([say('one'), say('two')]);

  await chat(scriptedTerminal(['first session']), model, root, 'a');
  await chat(scriptedTerminal(['second session']), model, root, 'b');

  expect(model.lastMessages).toEqual([{ role: 'user', content: 'second session' }]);
});

test('saves each session as a file inside the project, hidden from the tools', async () => {
  const root = copyOfProject();
  const model = new MockOllama([useTools({ name: 'list_files', input: { path: '.' } }), say('ok')]);

  await chat(scriptedTerminal(['list']), model, root, 'session-1');

  expect(readFileSync(join(root, '.coding-agent/sessions/coding-agent/session-1.jsonl'), 'utf8')).toContain(
    '"phase":"completed"',
  );
  expect(model.lastMessages.at(-1)).toMatchObject({ content: 'README.md\npackage.json\nsrc/' });
});

test('/rewind goes back one turn in a new session', async () => {
  const root = copyOfProject();
  const model = new MockOllama([say('Noted: tabs.'), say('Noted: spaces.'), say('You prefer tabs.')]);
  const terminal = scriptedTerminal([
    'I prefer tabs.',
    'No wait, I prefer spaces.',
    '/rewind',
    'What do I prefer?',
  ]);

  await chat(terminal, model, root, 'session-1');

  expect(terminal.transcript).toMatch(/\[session\] rewound one turn, now in session [0-9a-f-]{36}/);
  // The second turn is gone from what the model sees.
  expect(model.lastMessages).toEqual([
    { role: 'user', content: 'I prefer tabs.' },
    { role: 'assistant', content: 'Noted: tabs.' },
    { role: 'user', content: 'What do I prefer?' },
  ]);
  saveTranscript(
    'rewind',
    terminal.transcript.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '7c1f0c9e-…'),
  );
});

test('/rewind says so when there is no earlier turn', async () => {
  const terminal = scriptedTerminal(['/rewind', 'hello', '/rewind']);

  await chat(terminal, new MockOllama(say('hi')), copyOfProject(), 'session-1');

  expect(terminal.transcript.match(/nothing to rewind to/g)).toHaveLength(2);
});

test('starts a new session with a random id when none is given', async () => {
  const terminal = scriptedTerminal([]);

  await chat(terminal, new MockOllama(say('hi')), copyOfProject());

  expect(terminal.transcript).toMatch(/\[session\] new session [0-9a-f-]{36}/);
});

test('keeps the question of a failed turn, so the next line continues from it', async () => {
  const model = new MockOllama(say('Here is the answer to both.'));
  let calls = 0;
  const flaky = {
    invoke: async (...args: Parameters<MockOllama['invoke']>) => {
      calls += 1;
      if (calls === 1) throw new Error('connection refused');
      return model.invoke(...args);
    },
  };
  const terminal = scriptedTerminal(['first question', 'please try again']);

  await chat(terminal, flaky, copyOfProject(), 'session-1');

  expect(terminal.transcript).toContain('error: connection refused');
  // The failed turn was saved as paused. The next line is added to it and the step runs again.
  expect(model.lastMessages).toEqual([
    { role: 'user', content: 'first question' },
    { role: 'user', content: 'please try again' },
  ]);
  expect(terminal.transcript).toContain('Here is the answer to both.');
});
