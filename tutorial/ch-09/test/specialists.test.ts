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

/** A helper model that takes a while, reports how many calls overlap, and names its task. */
function slowHelper(ms: number | ((task: string) => number)) {
  const helper = {
    calls: 0,
    inFlight: 0,
    maxInFlight: 0,
    invoke: (async (messages) => {
      helper.calls += 1;
      helper.inFlight += 1;
      helper.maxInFlight = Math.max(helper.maxInFlight, helper.inFlight);
      const task = messages[0]?.role === 'user' ? String(messages[0].content) : '';
      await new Promise((done) => setTimeout(done, typeof ms === 'number' ? ms : ms(task)));
      helper.inFlight -= 1;
      return say(`Report on "${task}".`);
    }) as LLM['invoke'],
  };
  return helper;
}

const ask = (task: string) => ({ name: 'ask_explorer', input: { task } });
/** The order in which the helper model of the parallel test answers: quickest first. */
const order = (line: string) => (line.includes('coupons') ? 0 : line.includes('scripts') ? 1 : 2);

test('three helpers asked in one message work at the same time', async () => {
  const main = counted([
    useTools(ask('How is the total computed?'), ask('How do coupons work?'), ask('Which scripts exist?')),
    say('Here is the overview of the project.'),
  ]);
  // The second question is the quickest to answer, the first the slowest.
  const helper = slowHelper((task) => (task.includes('total') ? 280 : task.includes('coupons') ? 40 : 160));
  const terminal = scriptedTerminal(['Give me an overview of this project.']);

  await chat(terminal, main, copyOfProject(), 'session-1', [], helper);

  expect(helper.calls).toBe(3);
  expect(helper.maxInFlight).toBe(3);
  // Every call got its own report.
  const reports = main.mock.lastMessages.filter((message) => message.role === 'tool');
  expect(reports.map((message) => message.content).sort()).toEqual([
    'Report on "How do coupons work?".',
    'Report on "How is the total computed?".',
    'Report on "Which scripts exist?".',
  ]);
  expect(new Set(reports.map((message) => message.toolCallId)).size).toBe(3);
  // All three started before the first one was done.
  const progress = terminal.transcript.match(/\[explorer\] (started|done): .*/g) ?? [];
  expect(progress.slice(0, 3).sort()).toEqual([
    '[explorer] started: How do coupons work?',
    '[explorer] started: How is the total computed?',
    '[explorer] started: Which scripts exist?',
  ]);
  expect(progress.slice(3).sort()).toEqual([
    '[explorer] done: How do coupons work?',
    '[explorer] done: How is the total computed?',
    '[explorer] done: Which scripts exist?',
  ]);
  // The helpers start at the same moment and end by their own speed. Save the lines of each
  // group in a fixed order, so the file is the same on every run.
  const lines = terminal.transcript.split('\n');
  const first = lines.findIndex((line) => line.startsWith('[explorer]'));
  const sorted = [...progress.slice(0, 3).sort(), ...progress.slice(3).sort((a, b) => order(a) - order(b))];
  lines.splice(first, sorted.length, ...sorted);
  saveTranscript('parallel', lines.join('\n'));
});

test('more calls than branches: a branch takes its calls one after the other', async () => {
  const main = counted([useTools(ask('a'), ask('b'), ask('c'), ask('d'), ask('e')), say('Done.')]);
  const helper = slowHelper(20);

  await chat(scriptedTerminal(['Five questions.']), main, copyOfProject(), 'session-1', [], helper);

  expect(helper.calls).toBe(5);
  expect(helper.maxInFlight).toBe(3);
  expect(main.mock.lastMessages.filter((message) => message.role === 'tool')).toHaveLength(5);
});

test('the reports are added to the conversation once', async () => {
  const main = counted([useTools(ask('a'), ask('b')), say('First answer.'), say('Second answer.')]);

  await chat(scriptedTerminal(['Two questions.', 'And now?']), main, copyOfProject(), 'session-1', [], slowHelper(1));

  expect(main.mock.lastMessages.map((message) => message.role)).toEqual([
    'user',
    'assistant',
    'tool',
    'tool',
    'assistant',
    'user',
  ]);
});

test('when one branch pauses, the helpers that finished are not run again', async () => {
  const root = copyOfProjectWithGit();
  mcp = await connectMcp([gitServer(root)]);
  const main = counted([
    useTools(ask('How do coupons work?'), { name: 'ask_reviewer', input: { task: 'Review.' } }),
    say('Explored and reviewed.'),
  ]);
  // The explorer answers at once. The reviewer first wants a git tool, which needs a yes.
  const helper = {
    calls: [] as string[],
    invoke: (async (_messages, options) => {
      const who = String(options?.system).includes('explorer') ? 'explorer' : 'reviewer';
      helper.calls.push(who);
      if (who === 'explorer') return say('Coupons are looked up in src/discount.ts.');
      return helper.calls.filter((name) => name === 'reviewer').length === 1
        ? useTools({ name: 'git__status', input: {} })
        : say('OK');
    }) as LLM['invoke'],
  };
  const terminal = scriptedTerminal(['Explore and review.', 'y']);

  await chat(terminal, main, root, 'session-1', [mcp], helper);

  expect(terminal.transcript).toContain('Allow the reviewer to use git__status {}? [y/n] y');
  expect(helper.calls.sort()).toEqual(['explorer', 'reviewer', 'reviewer']);
  expect(main.calls).toBe(2);
  expect(terminal.transcript).toContain('Explored and reviewed.');
});

test('two branches that pause are answered one question at a time', async () => {
  const root = copyOfProjectWithGit();
  mcp = await connectMcp([gitServer(root)]);
  // Two calls with the same text: the branches run at the same time, so their lines can come
  // in either order. With equal text the session reads the same on every run.
  const review = { name: 'ask_reviewer', input: { task: 'Review the change.' } };
  const main = counted([useTools(review, review), say('Both reviewed.')]);
  // Each reviewer first wants a git tool, then answers.
  let calls = 0;
  const helper = {
    invoke: (async () => ((calls += 1) <= 2 ? useTools({ name: 'git__status', input: {} }) : say('OK'))) as LLM['invoke'],
  };
  const terminal = scriptedTerminal(['Review two things.', 'y', 'n']);

  await chat(terminal, main, root, 'session-1', [mcp], helper);

  expect(terminal.transcript.match(/Allow the reviewer to use git__status/g)).toHaveLength(2);
  const reports = main.mock.lastMessages.filter((message) => message.role === 'tool');
  expect(reports.map((message) => message.content)).toEqual(['OK', 'OK']);
  expect(calls).toBe(4);
  saveTranscript('two-questions', terminal.transcript);
});
