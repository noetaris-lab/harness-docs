// A small MCP server that reads the git state of one folder.
// Start it with:  tsx mcp-servers/git.ts <folder>
// It talks MCP over stdin and stdout, so it prints nothing else there.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const run = promisify(execFile);
const folder = process.argv[2] ?? process.cwd();

async function git(...args: string[]): Promise<string> {
  const { stdout } = await run('git', args, { cwd: folder });
  return stdout.trim() === '' ? '(nothing)' : stdout.trimEnd();
}

const server = new Server({ name: 'git', version: '1.0.0' }, { capabilities: { tools: {} } });

// #region list
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'status',
      description: 'Show which files are changed, added or deleted since the last commit.',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'diff',
      description: 'Show the uncommitted changes as a diff.',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'log',
      description: 'Show the last commits, newest first.',
      inputSchema: {
        type: 'object',
        properties: { limit: { type: 'number', description: 'How many commits. Default 5.' } },
      },
    },
  ],
}));
// #endregion list

// #region call
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: input } = request.params;
  try {
    let text: string;
    if (name === 'status') text = await git('status', '--short');
    else if (name === 'diff') text = await git('diff');
    else if (name === 'log') text = await git('log', '--oneline', `-${Number(input?.limit ?? 5)}`);
    else throw new Error(`unknown tool: ${name}`);
    return { content: [{ type: 'text', text }] };
  } catch (error) {
    // MCP reports a failed tool in the result, not as a protocol error.
    return { content: [{ type: 'text', text: String(error instanceof Error ? error.message : error) }], isError: true };
  }
});
// #endregion call

await server.connect(new StdioServerTransport());
