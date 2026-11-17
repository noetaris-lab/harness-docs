// #region imports
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MockOllama } from '@noetaris/harness-ollama';
import { MockObserver, runRoute, runStep } from '@noetaris/harness-testing';
import { expect, test } from 'vitest';
import { createCodingAgent, harness, MAX_ROUNDS } from '../src/agent.ts';
import { createImageStore, type ChatMessage } from '../src/images.ts';
import { createSessionStore } from '../src/sessions.ts';
import { noSpecialists } from '../src/specialists.ts';
import { createTools } from '../src/tools.ts';
import { copyOfProject, say, useTools } from './support.ts';
// #endregion imports

// #region slots
/** What the steps get on `ctx`, for a temp copy of the fixture project. */
function slotsFor(root: string, model = new MockOllama(say('ok'))) {
  return {
    model,
    prompt: 'You are a test agent.',
    tools: createTools(root),
    images: createImageStore(root),
    specialists: noSpecialists,
  };
}
// #endregion slots

// #region messages
const user: ChatMessage = { role: 'user', content: 'Fix the cart.' };
const edit = {
  id: 'call-1',
  name: 'edit_file',
  input: { path: 'src/cart.ts', old_text: 'sum += item.price;', new_text: 'sum += item.price * item.quantity;' },
};
const wantsEdit: ChatMessage = { role: 'assistant', content: '', toolCalls: [edit] };
// #endregion messages

// #region route
test('the route of think names what the model did', () => {
  const answer: ChatMessage = { role: 'assistant', content: 'Done.' };

  expect(runRoute(harness, 'think', { state: { messages: [user, answer], rounds: 1 } })).toBe('answer');
  expect(runRoute(harness, 'think', { state: { messages: [user, wantsEdit], rounds: 1 } })).toBe('use_tools');
  expect(runRoute(harness, 'think', { state: { messages: [user, wantsEdit], rounds: MAX_ROUNDS } })).toBe(
    'too_many_rounds',
  );
  // The model call was cut by a stop: think added no message.
  expect(runRoute(harness, 'think', { state: { messages: [user], rounds: 0 } })).toBe('stopped');
});
// #endregion route

// #region think
test('think sends the conversation to the model and keeps its tool calls', async () => {
  const model = new MockOllama(useTools({ name: 'read_file', input: { path: 'README.md' } }));

  const result = await runStep(harness, 'think', {
    slots: slotsFor(copyOfProject(), model),
    state: { messages: [user], rounds: 0 },
  });

  expect(model.lastMessages).toEqual([user]);
  expect(model.lastOptions.system).toBe('You are a test agent.');
  expect(result.error).toBeNull();
  expect(result.state).toEqual({
    messages: [{ role: 'assistant', content: '', toolCalls: [expect.objectContaining({ name: 'read_file' })] }],
    rounds: 1,
  });
});
// #endregion think

// #region pause
test('action pauses on a permission question before it changes a file', async () => {
  const root = copyOfProject();

  const result = await runStep(harness, 'action', {
    slots: slotsFor(root),
    state: { messages: [user, wantsEdit], changedFiles: [] },
  });

  expect(result.interrupted).toEqual({
    interruptId: 'call-1',
    prompt: { tool: 'edit_file', input: edit.input },
  });
  // A paused step has no update, and it has not touched the file.
  expect(result.state).toBeNull();
  expect(readFileSync(join(root, 'src/cart.ts'), 'utf8')).toContain('sum += item.price;');
});
// #endregion pause

// #region replay
test('action runs the tool when the question is already answered', async () => {
  const root = copyOfProject();

  const result = await runStep(harness, 'action', {
    slots: slotsFor(root),
    state: { messages: [user, wantsEdit], changedFiles: [] },
    // The same step again, as after a resume: the interrupt returns this answer.
    interruptResponses: { 'call-1': true },
  });

  expect(result.interrupted).toBeNull();
  expect(result.state).toEqual({
    messages: [{ role: 'tool', toolCallId: 'call-1', content: 'edited src/cart.ts' }],
    changedFiles: ['src/cart.ts'],
  });
  expect(result.events.map((event) => event.name)).toEqual(['tool.call', 'tool.result']);
  expect(readFileSync(join(root, 'src/cart.ts'), 'utf8')).toContain('item.price * item.quantity');
});

test('action tells the model when the person says no', async () => {
  const result = await runStep(harness, 'action', {
    slots: slotsFor(copyOfProject()),
    state: { messages: [user, wantsEdit], changedFiles: [] },
    interruptResponses: { 'call-1': false },
  });

  expect(result.state?.messages).toEqual([
    { role: 'tool', toolCallId: 'call-1', content: 'The user did not allow this tool call.' },
  ]);
  expect(result.events).toEqual([]);
});
// #endregion replay

// #region error
test('a step that throws is reported, not thrown', async () => {
  const broken = { invoke: async () => Promise.reject(new Error('model is down')) };

  const result = await runStep(harness, 'think', {
    slots: { ...slotsFor(copyOfProject()), model: broken },
    state: { messages: [user], rounds: 0 },
  });

  expect(result.error?.message).toBe('model is down');
  expect(result.state).toBeNull();
});
// #endregion error

// #region observer
test('a whole turn visits the steps in order', async () => {
  const root = copyOfProject();
  const model = new MockOllama([
    useTools({ name: 'read_file', input: { path: 'src/cart.ts' } }),
    say('`total` ignores the quantity.'),
  ]);
  const agent = createCodingAgent(root, createSessionStore(root), model);
  const observer = new MockObserver();

  const outcome = await agent.run({ messages: [user] }, { sessionId: 'test', observer });

  expect(outcome.signal).toBe('answer');
  // The steps of the main loop, in the order they settled. The fork counts as one step.
  expect(observer.settled().map((call) => call.ctx.stepName)).toEqual([
    'think',
    'action',
    'delegate',
    'collect',
    'think',
  ]);
  // The steps inside one branch of the fork.
  expect(observer.settled(['helper1']).map((call) => call.ctx.stepName)).toEqual(['ask1']);
  expect(observer.settled().map((call) => call.event.signal)).toEqual([
    'use_tools',
    undefined,
    undefined,
    undefined,
    'answer',
  ]);
  // Events from the model adapter and from runTool, in order.
  expect(observer.calls.onEvent.map((call) => call.name)).toEqual([
    'llm.request',
    'llm.response',
    'tool.call',
    'tool.result',
    'llm.request',
    'llm.response',
  ]);
  // Each branch of the fork ends like a small run of its own, so the main run's end comes last.
  expect(observer.calls.onRunEnd.at(-1)?.event.signal).toBe('answer');
});
// #endregion observer
