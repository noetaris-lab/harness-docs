// #region imports
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MockOllama } from '@noetaris/harness-ollama';
import { expect, test } from 'vitest';
import { chat } from '../src/chat.ts';
import { MAX_ROUNDS } from '../src/agent.ts';
import { copyOfProject, say, scriptedTerminal, useTools } from './support.ts';
// #endregion imports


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
    'ask_explorer',
    'ask_reviewer',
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
  expect(model.lastMessages[2]).toMatchObject({ content: 'README.md\npackage.json\nshots/\nsrc/' });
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
  const terminal = scriptedTerminal(['The cart total ignores the quantity. Fix it.', 'y']);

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
  const terminal = scriptedTerminal(['Add a todo file and fix the README title.', 'y', 'y', 'y']);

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
  const terminal = scriptedTerminal(['Change it.', 'y']);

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
  const terminal = scriptedTerminal(['Write a.txt', 'y', 'Anything else to change?']);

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

test('a tool name that no toolbox has comes back to the model as an error, and the turn goes on', async () => {
  const model = new MockOllama([
    useTools({ name: 'git_status', input: {} }),
    say('I do not have that tool. I can read the files instead.'),
  ]);
  const terminal = scriptedTerminal(['What changed in this project?']);

  await chat(terminal, model, copyOfProject());

  expect(model.lastMessages.at(-1)).toMatchObject({ role: 'tool', content: 'Error: unknown tool: git_status' });
  expect(terminal.transcript).toContain('I do not have that tool.');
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
  expect(model.lastMessages.at(-1)).toMatchObject({ content: 'README.md\npackage.json\nshots/\nsrc/' });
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

  expect(terminal.transcript).toMatch(/\[session\] rewound, now in session [0-9a-f-]{36}/);
  // The second turn is gone from what the model sees.
  expect(model.lastMessages).toEqual([
    { role: 'user', content: 'I prefer tabs.' },
    { role: 'assistant', content: 'Noted: tabs.' },
    { role: 'user', content: 'What do I prefer?' },
  ]);
});

test('/rewind works again in a session that a rewind made', async () => {
  const root = copyOfProject();
  const model = new MockOllama([say('A1'), say('A2'), say('A3'), say('A4')]);
  const terminal = scriptedTerminal(['one', 'two', '/rewind', 'three', '/rewind', 'four']);

  await chat(terminal, model, root, 'session-1');

  expect(terminal.transcript).not.toMatch(/nothing to rewind to/);
  // Both rewinds took a turn back: "two" and "three" are gone.
  expect(model.lastMessages).toEqual([
    { role: 'user', content: 'one' },
    { role: 'assistant', content: 'A1' },
    { role: 'user', content: 'four' },
  ]);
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

  expect(terminal.transcript).toContain('The turn failed: connection refused');
  // The failed turn was saved as paused. The next line is added to it and the step runs again.
  expect(model.lastMessages).toEqual([
    { role: 'user', content: 'first question' },
    { role: 'user', content: 'please try again' },
  ]);
  expect(terminal.transcript).toContain('Here is the answer to both.');
});

// #region fix
const fix = {
  name: 'edit_file',
  input: { path: 'src/cart.ts', old_text: 'sum += item.price;', new_text: 'sum += item.price * item.quantity;' },
};
// #endregion fix

// #region chat-test
test('asks before it changes a file, and changes it after a yes', async () => {
  const root = copyOfProject();
  const model = new MockOllama([
    useTools({ name: 'read_file', input: { path: 'src/cart.ts' } }),
    useTools(fix),
    say('Fixed. `total` now multiplies each price by `item.quantity`.'),
  ]);
  const terminal = scriptedTerminal(['The cart total ignores the quantity. Fix it.', 'y']);

  await chat(terminal, model, root, 'session-1');

  expect(terminal.transcript).toContain('Allow edit_file {"path":"src/cart.ts",');
  expect(readFileSync(join(root, 'src/cart.ts'), 'utf8')).toContain('item.price * item.quantity');
  expect(terminal.transcript).toContain('[changed] src/cart.ts');
});
// #endregion chat-test

test('does not change the file after a no, and tells the model', async () => {
  const root = copyOfProject();
  const model = new MockOllama([useTools(fix), say('I did not change the file. What should I do instead?')]);
  const terminal = scriptedTerminal(['Fix the cart.', 'n']);

  await chat(terminal, model, root, 'session-1');

  expect(readFileSync(join(root, 'src/cart.ts'), 'utf8')).toContain('sum += item.price;');
  expect(model.lastMessages.at(-1)).toEqual({
    role: 'tool',
    toolCallId: expect.any(String),
    content: 'The user did not allow this tool call.',
  });
  expect(terminal.transcript).not.toContain('[changed]');
});

test('does not ask for tools that only read', async () => {
  const model = new MockOllama([useTools({ name: 'read_file', input: { path: 'README.md' } }), say('ok')]);
  const terminal = scriptedTerminal(['Read the README.']);

  await chat(terminal, model, copyOfProject());

  expect(terminal.transcript).not.toContain('Allow ');
});

test('asks once for each change, and runs every tool one time only', async () => {
  const root = copyOfProject();
  const model = new MockOllama([
    useTools(
      { name: 'write_file', input: { path: 'log.txt', content: 'one\n' } },
      { name: 'edit_file', input: { path: 'README.md', old_text: '# shop', new_text: '# Shop' } },
      { name: 'write_file', input: { path: 'skipped.txt', content: 'x' } },
    ),
    say('Done.'),
  ]);
  const terminal = scriptedTerminal(['Do three things.', 'y', 'y', 'n']);

  await chat(terminal, model, root, 'session-1');

  expect(terminal.transcript.match(/Allow /g)).toHaveLength(3);
  // The step ran four times (three pauses), but no tool ran before the last answer.
  expect(terminal.transcript.match(/\[tool\]/g)).toHaveLength(2);
  expect(readFileSync(join(root, 'README.md'), 'utf8')).toContain('# Shop');
  expect(existsSync(join(root, 'skipped.txt'))).toBe(false);
  expect(terminal.transcript).toContain('[changed] log.txt, README.md');
});

test('keeps an open question when the program is closed, and asks it again on the next start', async () => {
  const root = copyOfProject();
  const model = new MockOllama([useTools(fix), say('Fixed.')]);

  // The input ends while the question is open.
  const first = scriptedTerminal(['Fix the cart.']);
  await chat(first, model, root, 'session-1');
  expect(readFileSync(join(root, 'src/cart.ts'), 'utf8')).toContain('sum += item.price;');

  // The program starts again with the same session.
  const second = scriptedTerminal(['y']);
  await chat(second, model, root, 'session-1');

  expect(second.transcript).toContain('[session] continuing session session-1 (paused)');
  expect(second.transcript).toContain('Allow edit_file');
  // The resumed run gets the listeners again, so the tool line is printed.
  expect(second.transcript).toContain('[tool] edit_file');
  expect(readFileSync(join(root, 'src/cart.ts'), 'utf8')).toContain('item.price * item.quantity');
  expect(second.transcript).toContain('Fixed.');
});

test('a new message cannot skip an open question', async () => {
  const root = copyOfProject();
  const model = new MockOllama([useTools(fix), say('Fixed.'), say('Hello again.')]);

  await chat(scriptedTerminal(['Fix the cart.']), model, root, 'session-1');
  const second = scriptedTerminal(['n', 'hello']);
  await chat(second, model, root, 'session-1');

  // The first line answered the open question; only then did the next message run.
  expect(second.transcript).toContain('Allow edit_file');
  expect(second.transcript).toContain('Hello again.');
});

test('Ctrl+C stops a turn during the model call, and the next message continues it', async () => {
  const root = copyOfProject();
  const model = new MockOllama([say('Here is the long answer.')], { latencyMs: 200 });
  const terminal = scriptedTerminal(['Explain the whole project.', 'Go on.']);
  // Press Ctrl+C shortly after the first model call starts.
  const original = terminal.ask;
  let asked = 0;
  terminal.ask = async () => {
    asked += 1;
    if (asked === 1) setTimeout(() => terminal.pressCtrlC(), 30);
    return original();
  };

  await chat(terminal, model, root, 'session-1');

  expect(terminal.transcript).toContain('^C\n[stopped] Your next message continues this turn.');
  expect(model.lastMessages).toEqual([
    { role: 'user', content: 'Explain the whole project.' },
    { role: 'user', content: 'Go on.' },
  ]);
  expect(terminal.transcript).toContain('Here is the long answer.');
});

test('Ctrl+C with no turn running is not handled by the chat', async () => {
  const terminal = scriptedTerminal([]);
  await chat(terminal, new MockOllama(say('hi')), copyOfProject());

  expect(terminal.pressCtrlC()).toBe(false);
});

test('/rewind goes back a whole turn, also when the turn had a question', async () => {
  const root = copyOfProject();
  const model = new MockOllama([
    say('Hello.'),
    useTools({ name: 'write_file', input: { path: 'a.txt', content: 'a' } }),
    say('Wrote a.txt.'),
    say('You only said hi.'),
  ]);
  const terminal = scriptedTerminal(['hi', 'Write a.txt', 'y', '/rewind', 'What did I say so far?']);

  await chat(terminal, model, root, 'session-1');

  expect(model.lastMessages).toEqual([
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: 'Hello.' },
    { role: 'user', content: 'What did I say so far?' },
  ]);
  expect(terminal.transcript).toContain('You only said hi.');
});
