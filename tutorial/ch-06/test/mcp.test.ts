import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MockOllama } from '@noetaris/harness-ollama';
import { afterEach, expect, test } from 'vitest';
import { chat } from '../src/chat.ts';
import { connectMcp, mergeTools, type McpServer, type McpToolbox } from '../src/mcp.ts';
import { createTools } from '../src/tools.ts';
import { copyOfProjectWithGit, gitServer, saveTranscript, say, scriptedTerminal, useTools } from './support.ts';

let mcp: McpToolbox | undefined;
afterEach(async () => {
  await mcp?.close();
  mcp = undefined;
});

test('lists the tools of a server under the server name', async () => {
  mcp = await connectMcp([gitServer(copyOfProjectWithGit())]);

  expect(mcp.definitions.map((tool) => tool.name)).toEqual(['git__status', 'git__diff', 'git__log']);
  expect(mcp.definitions[0]?.description).toBe(
    'Show which files are changed, added or deleted since the last commit.',
  );
});

test('calls a tool on the server and returns its text', async () => {
  const root = copyOfProjectWithGit();
  mcp = await connectMcp([gitServer(root)]);

  expect(await mcp.run('git__status', {})).toBe('(nothing)');
  writeFileSync(join(root, 'README.md'), '# Shop\n');
  expect(await mcp.run('git__status', {})).toBe(' M README.md');
  expect(await mcp.run('git__log', { limit: 1 })).toMatch(/^[0-9a-f]{7,} Add the shop$/);
});

test('turns a failed MCP tool into an error', async () => {
  mcp = await connectMcp([gitServer(join(copyOfProjectWithGit(), 'no-such-folder'))]);

  await expect(mcp.run('git__status', {})).rejects.toThrow();
  await expect(mcp.run('git__nope', {})).rejects.toThrow('no MCP tool named: git__nope');
});

test('merged tools go to the toolbox that owns them', async () => {
  const root = copyOfProjectWithGit();
  mcp = await connectMcp([gitServer(root)]);
  const tools = mergeTools(createTools(root), mcp);

  expect(tools.definitions.map((tool) => tool.name)).toEqual([
    'list_files',
    'read_file',
    'grep',
    'edit_file',
    'write_file',
    'git__status',
    'git__diff',
    'git__log',
  ]);
  expect(await tools.run('list_files', { path: 'src' })).toBe('cart.ts\ndiscount.ts');
  expect(await tools.run('git__status', {})).toBe('(nothing)');
  expect(tools.needsPermission('read_file')).toBe(false);
  expect(tools.needsPermission('edit_file')).toBe(true);
  expect(tools.needsPermission('git__status')).toBe(true);
  expect(tools.changesFile('git__status')).toBe(false);
  // A name that no toolbox has: the two questions answer no, and only `run` fails.
  expect(tools.needsPermission('nope')).toBe(false);
  expect(tools.changesFile('nope')).toBe(false);
  await expect(tools.run('nope', {})).rejects.toThrow('unknown tool: nope');
});

test('the agent uses an MCP tool after the person allows it', async () => {
  const root = copyOfProjectWithGit();
  writeFileSync(join(root, 'README.md'), '# Shop\n\nA tiny shopping cart.\n');
  mcp = await connectMcp([gitServer(root)]);
  const model = new MockOllama([
    useTools({ name: 'git__status', input: {} }),
    say('One file has uncommitted changes: README.md.'),
  ]);
  const terminal = scriptedTerminal(['What did I change since the last commit?', 'y']);

  await chat(terminal, model, root, 'session-1', [mcp]);

  expect(model.lastOptions.tools?.map((tool) => tool.name)).toContain('git__status');
  expect(terminal.transcript).toContain('Allow git__status {}? [y/n] y');
  expect(model.lastMessages.at(-1)).toMatchObject({ role: 'tool', content: ' M README.md' });
  expect(terminal.transcript).not.toContain('[changed]');
  saveTranscript('mcp', terminal.transcript);
});

test('a refused MCP tool is not called', async () => {
  const root = copyOfProjectWithGit();
  mcp = await connectMcp([gitServer(root)]);
  const model = new MockOllama([useTools({ name: 'git__log', input: {} }), say('I will not look at the log.')]);
  const terminal = scriptedTerminal(['Show the log', 'n']);

  await chat(terminal, model, root, 'session-1', [mcp]);

  expect(model.lastMessages.at(-1)).toMatchObject({ content: 'The user did not allow this tool call.' });
  expect(terminal.transcript).not.toContain('[tool] git__log');
});

test('the example config starts the git server', async () => {
  const root = copyOfProjectWithGit();
  const example = JSON.parse(readFileSync(new URL('../mcp.example.json', import.meta.url), 'utf8')) as {
    servers: McpServer[];
  };
  const server = example.servers[0]!;
  // The example has a placeholder folder and a script path relative to the chapter folder.
  const args = server.args!.map((arg) =>
    arg === 'path/to/a/project' ? root : arg.endsWith('.ts') ? fileURLToPath(new URL(`../${arg}`, import.meta.url)) : arg,
  );

  mcp = await connectMcp([{ ...server, args }]);

  expect(mcp.definitions.map((tool) => tool.name)).toEqual(['git__status', 'git__diff', 'git__log']);
});
