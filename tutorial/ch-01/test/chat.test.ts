import { MockOllama } from '@noetaris/harness-ollama';
import { expect, test } from 'vitest';
import { chat } from '../src/chat.ts';
import { saveTranscript, say, scriptedTerminal } from './support.ts';

test('answers each question and remembers the conversation', async () => {
  const model = new MockOllama([
    say('`const` cannot be assigned again. `let` can.'),
    say('Use `const` by default. Use `let` only when the value must change.'),
  ]);
  const terminal = scriptedTerminal([
    'What is the difference between let and const?',
    'Which one should I use?',
    '/exit',
  ]);

  await chat(terminal, model);

  // The second call carries the whole conversation: question, answer, question.
  expect(model.lastMessages).toEqual([
    { role: 'user', content: 'What is the difference between let and const?' },
    { role: 'assistant', content: '`const` cannot be assigned again. `let` can.' },
    { role: 'user', content: 'Which one should I use?' },
  ]);
  expect(terminal.transcript).toContain('Use `const` by default.');
  saveTranscript('chat', terminal.transcript);
});

test('sends the system prompt and the run signal with every model call', async () => {
  const model = new MockOllama(say('ok'));

  await chat(scriptedTerminal(['hello']), model);

  expect(model.lastOptions.system).toMatch(/^You are a coding agent/);
  expect(model.lastOptions.signal).toBeInstanceOf(AbortSignal);
});

test('prints the error and keeps going when the model call fails', async () => {
  const model = new MockOllama(say('still here'));
  let calls = 0;
  const flaky = {
    invoke: async (...args: Parameters<MockOllama['invoke']>) => {
      calls += 1;
      if (calls === 1) throw new Error('connection refused');
      return model.invoke(...args);
    },
  };
  const terminal = scriptedTerminal(['first', 'second']);

  await chat(terminal, flaky);

  expect(terminal.transcript).toContain('error: connection refused');
  expect(terminal.transcript).toContain('still here');
  // The failed turn is not kept: the next call starts from a clean conversation.
  expect(model.lastMessages).toEqual([{ role: 'user', content: 'second' }]);
});

test('ends when the input closes', async () => {
  const model = new MockOllama(say('ok'));
  await expect(chat(scriptedTerminal([]), model)).resolves.toBeUndefined();
});
