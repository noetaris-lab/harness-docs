import { fileURLToPath } from 'node:url';
import { MCPManager, MCPNotConnectedError, MCPToolNotFoundError, type MCPClient } from '@noetaris/harness-mcp';
import type { Message } from '@noetaris/harness-types';
import { afterEach, expect, test, vi } from 'vitest';
import { captureOutput, saveOutput } from '../../../_shared/capture.ts';
import { callTools, say, scripted } from '../../../_shared/scripted.ts';
import { createToolAgent } from '../tool-loop/tool-loop.ts';
import { askWithNotes, callMcpTool, closeAll, connectStdio, connectTwo, mcpTools, refreshingManager } from './connect.ts';

// The sample server, started with Node and tsx as a child process.
const server = fileURLToPath(new URL('./notes-server.ts', import.meta.url));
const start = () => connectStdio(process.execPath, ['--import', 'tsx', server]);

let client: MCPClient | undefined;
afterEach(async () => {
  await client?.disconnect();
  client = undefined;
});

test('a connected server lists its tools as Tool objects', async () => {
  client = await start();

  expect(client.tools()).toEqual([
    {
      name: 'add',
      description: 'Save a short note.',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    },
    { name: 'list', description: 'List all saved notes.', inputSchema: { type: 'object', properties: {} } },
  ]);
});

test('a tool is called by its own name, and an error result becomes a thrown error', async () => {
  client = await start();

  expect(await callMcpTool(client, 'add', { text: 'buy milk' })).toBe('saved note 1');
  expect(await callMcpTool(client, 'list', {})).toBe('buy milk');
  await expect(callMcpTool(client, 'add', {})).rejects.toThrow('text is missing');
});

test('with a prefix, a tool is listed and called under the prefixed name', async () => {
  client = await connectStdio(process.execPath, ['--import', 'tsx', server], 'notes');

  expect(client.tools().map((tool) => tool.name)).toEqual(['notes__add', 'notes__list']);
  expect(await callMcpTool(client, 'notes__add', { text: 'buy milk' })).toBe('saved note 1');
  // The client also takes the server's own name.
  expect(await callMcpTool(client, 'list', {})).toBe('buy milk');
});

test('a manager sends each call to the server that lists the tool', async () => {
  const { manager, clients } = await connectTwo(process.execPath, ['--import', 'tsx', server]);
  try {
    const tools = mcpTools(manager);
    expect(Object.keys(tools)).toEqual(['work__add', 'work__list', 'home__add', 'home__list']);

    await tools['work__add']!.run({ text: 'send the report' });
    await tools['home__add']!.run({ text: 'buy milk' });
    expect(await tools['work__list']!.run({})).toBe('send the report');
    expect(await tools['home__list']!.run({})).toBe('buy milk');

    // The manager does not guess the server for a name without a prefix.
    await expect(callMcpTool(manager, 'add', { text: 'x' })).rejects.toBeInstanceOf(MCPToolNotFoundError);
  } finally {
    await closeAll(clients);
  }
  // Both child processes were stopped.
  expect(clients.map((each) => each.connected)).toEqual([false, false]);
});

test('MCP tools work in the tool loop next to local tools', async () => {
  const model = scripted([
    callTools([{ name: 'get_weather', input: { city: 'Hanoi' } }]),
    callTools([{ name: 'notes__add', input: { text: 'Hanoi: rain, 24°C' } }]),
    say('I saved the weather as a note.'),
  ]);

  let outcome: Awaited<ReturnType<typeof askWithNotes>> | undefined;
  const output = await captureOutput(async () => {
    outcome = await askWithNotes(model, 'Note down the weather in Hanoi.', process.execPath, ['--import', 'tsx', server]);
  });

  expect(output).toBe('get_weather\nnotes__add\nnotes__list\n');
  const results = (outcome!.state.messages).filter((message) => message.role === 'tool');
  expect(results.map((message) => message.content)).toEqual(['Rain, 24°C', 'saved note 1']);
  saveOutput(import.meta.url, 'tools', output);
});

test('a client that was disconnected refuses further calls', async () => {
  const closed = await start();
  await closed.disconnect();

  expect(closed.connected).toBe(false);
  expect(() => closed.tools()).toThrow(MCPNotConnectedError);
});

test('a manager skips a client that was disconnected', async () => {
  const work = await connectStdio(process.execPath, ['--import', 'tsx', server], 'work');
  const home = await connectStdio(process.execPath, ['--import', 'tsx', server], 'home');
  const manager = new MCPManager([work, home]);
  try {
    await home.disconnect();

    expect(manager.tools().map((tool) => tool.name)).toEqual(['work__add', 'work__list']);
    expect(await callMcpTool(manager, 'work__add', { text: 'send the report' })).toBe('saved note 1');
    // A tool that only the disconnected client listed cannot be called.
    await expect(callMcpTool(manager, 'home__add', { text: 'buy milk' })).rejects.toMatchObject({
      name: 'MCPNotConnectedError',
      server: process.execPath,
    });
  } finally {
    await work.disconnect();
  }
});

test('the observer of the manager lists the tools again when a run starts', async () => {
  client = await start();
  const { manager, observer } = refreshingManager([client]);
  const discover = vi.spyOn(client, 'discover');

  const agent = createToolAgent(scripted([say('Hello.')]), mcpTools(manager));
  await agent.run({ messages: [{ role: 'user', content: 'Hi.' }] }, { observer });

  await vi.waitFor(() => expect(discover).toHaveBeenCalledTimes(1));
});
