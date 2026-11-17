import { fileURLToPath } from 'node:url';
import type { MCPClient } from '@noetaris/harness-mcp';
import type { Message } from '@noetaris/harness-types';
import { afterEach, expect, test } from 'vitest';
import { saveOutput } from '../../../_shared/capture.ts';
import { callTools, say, scripted } from '../../../_shared/scripted.ts';
import { createToolAgent, weatherTools } from '../tool-loop/tool-loop.ts';
import { callMcpTool, connectStdio, mcpTools } from './connect.ts';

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

test('MCP tools work in the tool loop next to local tools', async () => {
  client = await start();
  const tools = { ...weatherTools, ...mcpTools('notes', client) };
  const model = scripted([
    callTools([{ name: 'get_weather', input: { city: 'Hanoi' } }]),
    callTools([{ name: 'notes__add', input: { text: 'Hanoi: rain, 24°C' } }]),
    say('I saved the weather as a note.'),
  ]);

  const outcome = await createToolAgent(model, tools).run(
    { messages: [{ role: 'user', content: 'Note down the weather in Hanoi.' }] },
    {},
  );

  expect(Object.keys(tools)).toEqual(['get_weather', 'notes__add', 'notes__list']);
  const results = (outcome.state.messages as Message[]).filter((message) => message.role === 'tool');
  expect(results.map((message) => message.content)).toEqual(['Rain, 24°C', 'saved note 1']);
  expect(await callMcpTool(client, 'list', {})).toBe('Hanoi: rain, 24°C');
  saveOutput(import.meta.url, 'tools', `${Object.keys(tools).join('\n')}\n`);
});

test('a client that was disconnected refuses further calls', async () => {
  const closed = await start();
  await closed.disconnect();

  expect(() => closed.tools()).toThrow('not connected: client has been disconnected');
});
