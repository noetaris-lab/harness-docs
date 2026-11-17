import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MockOllama } from '@noetaris/harness-ollama';
import type { LLM, LLMResponse } from '@noetaris/harness-types';
import { afterEach, expect, test } from 'vitest';
import { chat } from '../src/chat.ts';
import { connectMcp, type McpToolbox } from '../src/mcp.ts';
import {
  copyOfProject,
  copyOfProjectWithGit,
  gitServer,
  saveTranscript,
  say,
  scriptedTerminal,
  useTools,
} from './support.ts';

let mcp: McpToolbox | undefined;
afterEach(async () => {
  await mcp?.close();
  mcp = undefined;
});

/** A scripted model that also counts its calls. */
function counted(responses: LLMResponse[]) {
  const mock = new MockOllama(responses);
  const model = {
    mock,
    calls: 0,
    invoke: ((messages, options) => {
      model.calls += 1;
      return mock.invoke(messages, options);
    }) as LLM['invoke'],
  };
  return model;
}

const fix = {
  name: 'edit_file',
  input: { path: 'src/cart.ts', old_text: 'sum += item.price;', new_text: 'sum += item.price * item.quantity;' },
};

test('the explorer answers a question and only its report reaches the main agent', async () => {
  const main = counted([
    useTools({ name: 'ask_explorer', input: { task: 'Where are coupons applied to the cart total?' } }),
    say('Coupons are applied in `applyDiscount` (src/discount.ts), called at the end of `total`.'),
  ]);
  const helper = counted([
    useTools({ name: 'grep', input: { text: 'applyDiscount' } }),
    useTools({ name: 'read_file', input: { path: 'src/discount.ts' } }),
    say('`total` (src/cart.ts:14) calls `applyDiscount` (src/discount.ts:6), which looks up the coupon rate.'),
  ]);
  const terminal = scriptedTerminal(['How do coupons work in this project?']);

  await chat(terminal, main, copyOfProject(), 'session-1', [], helper);

  // The helper has its own prompt and only read tools.
  expect(helper.mock.lastOptions.system).toMatch(/^You are the explorer/);
  expect(helper.mock.lastOptions.tools?.map((tool) => tool.name)).toEqual(['list_files', 'read_file', 'grep']);
  expect(helper.mock.lastMessages[0]).toEqual({
    role: 'user',
    content: 'Where are coupons applied to the cart total?',
  });
  // The main agent sees one tool result, the report. Not the helper's two tool calls.
  expect(main.mock.lastMessages.map((message) => message.role)).toEqual(['user', 'assistant', 'tool']);
  expect(main.mock.lastMessages.at(-1)).toMatchObject({
    content: '`total` (src/cart.ts:14) calls `applyDiscount` (src/discount.ts:6), which looks up the coupon rate.',
  });
  expect(terminal.transcript).toContain('[explorer] grep {"text":"applyDiscount"}');
  expect(terminal.transcript).toContain('[explorer] read_file {"path":"src/discount.ts"}');
  saveTranscript('explorer', terminal.transcript);
});

test("the reviewer's permission question is passed up, and nothing runs twice", async () => {
  const root = copyOfProjectWithGit();
  mcp = await connectMcp([gitServer(root)]);
  const main = counted([
    useTools(fix),
    useTools({ name: 'ask_reviewer', input: { task: 'src/cart.ts: total must multiply price by quantity.' } }),
    say('Fixed and reviewed: OK.'),
  ]);
  const helper = counted([useTools({ name: 'git__diff', input: {} }), say('OK')]);
  const terminal = scriptedTerminal(['Fix the cart total and have it reviewed.', 'y', 'y']);

  await chat(terminal, main, root, 'session-1', [mcp], helper);

  expect(terminal.transcript).toContain('Allow edit_file {');
  expect(terminal.transcript).toContain('Allow the reviewer to use git__diff {}? [y/n] y');
  // A helper that continues after an answer was resumed with agent.resume, which takes no
  // listeners: its tool call is not printed. The diff below proves that the tool ran.
  expect(terminal.transcript).not.toContain('[reviewer] git__diff {}');
  // The reviewer saw the real diff.
  expect(helper.mock.lastMessages.at(-1)).toMatchObject({ role: 'tool' });
  expect((helper.mock.lastMessages.at(-1) as { content: string }).content).toContain(
    '+    sum += item.price * item.quantity;',
  );
  // Each model was called once per response: the pauses did not repeat any call.
  expect(main.calls).toBe(3);
  expect(helper.calls).toBe(2);
  expect(main.mock.lastMessages.at(-1)).toMatchObject({ role: 'tool', content: 'OK' });
  expect(terminal.transcript).toContain('Fixed and reviewed: OK.');
  saveTranscript('reviewer', terminal.transcript);
});

test('a tool with a side effect and a helper in one message: the tool still runs once', async () => {
  const root = copyOfProjectWithGit();
  mcp = await connectMcp([gitServer(root)]);
  const main = counted([
    useTools(fix, { name: 'ask_reviewer', input: { task: 'Review src/cart.ts.' } }),
    say('Done.'),
  ]);
  const helper = counted([useTools({ name: 'git__status', input: {} }), say('OK')]);
  const terminal = scriptedTerminal(['Fix and review in one go.', 'y', 'y']);

  await chat(terminal, main, root, 'session-1', [mcp], helper);

  // If the edit had run again after the helper's pause, its result would be an error.
  const results = main.mock.lastMessages.filter((message) => message.role === 'tool');
  expect(results.map((message) => message.content)).toEqual(['edited src/cart.ts', 'OK']);
  expect(readFileSync(join(root, 'src/cart.ts'), 'utf8')).toContain('item.price * item.quantity');
});

test('a refused helper tool goes back to the helper, which still answers', async () => {
  const root = copyOfProjectWithGit();
  mcp = await connectMcp([gitServer(root)]);
  const main = counted([useTools({ name: 'ask_reviewer', input: { task: 'Review.' } }), say('The reviewer could not see the diff.')]);
  const helper = counted([useTools({ name: 'git__diff', input: {} }), say('Problem: I was not allowed to read the diff.')]);
  const terminal = scriptedTerminal(['Review my changes.', 'n']);

  await chat(terminal, main, root, 'session-1', [mcp], helper);

  expect(helper.mock.lastMessages.at(-1)).toMatchObject({ content: 'The user did not allow this tool call.' });
  expect(terminal.transcript).not.toContain('[reviewer] git__diff');
  expect(main.mock.lastMessages.at(-1)).toMatchObject({ content: 'Problem: I was not allowed to read the diff.' });
});

test("a helper's open question survives a restart of the program", async () => {
  const root = copyOfProjectWithGit();
  mcp = await connectMcp([gitServer(root)]);
  const main = counted([useTools({ name: 'ask_reviewer', input: { task: 'Review.' } }), say('Reviewed: OK.')]);
  const helper = counted([useTools({ name: 'git__status', input: {} }), say('OK')]);

  // The input ends while the reviewer's question is open.
  await chat(scriptedTerminal(['Review my changes.']), main, root, 'session-1', [mcp], helper);
  const second = scriptedTerminal(['y']);
  await chat(second, main, root, 'session-1', [mcp], helper);

  expect(second.transcript).toContain('Allow the reviewer to use git__status {}? [y/n] y');
  expect(second.transcript).toContain('Reviewed: OK.');
  expect(main.calls).toBe(2);
  expect(helper.calls).toBe(2);
});

test('tells the main agent when a helper fails', async () => {
  const main = counted([useTools({ name: 'ask_explorer', input: { task: 'Look.' } }), say('The explorer is not available.')]);
  const broken = {
    invoke: async () => {
      throw new Error('model overloaded');
    },
  };

  await chat(scriptedTerminal(['Explore.']), main, copyOfProject(), 'session-1', [], broken);

  expect(main.mock.lastMessages.at(-1)).toMatchObject({
    role: 'tool',
    content: 'Error: the explorer failed: model overloaded',
  });
});

test('helpers use the main model when no helper model is given', async () => {
  const model = counted([
    useTools({ name: 'ask_explorer', input: { task: 'Look.' } }),
    say('The report.'),
    say('Done.'),
  ]);

  await chat(scriptedTerminal(['Explore.']), model, copyOfProject(), 'session-1');

  expect(model.calls).toBe(3);
});
