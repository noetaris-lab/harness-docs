// A tiny MCP server for the samples: it keeps notes in memory.
// It talks MCP over stdin and stdout, so it must not print anything else there.
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const notes: string[] = [];
const server = new Server({ name: 'notes', version: '1.0.0' }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'add',
      description: 'Save a short note.',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    },
    { name: 'list', description: 'List all saved notes.', inputSchema: { type: 'object', properties: {} } },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: input } = request.params;
  if (name === 'add') {
    if (typeof input?.text !== 'string') return { content: [{ type: 'text', text: 'text is missing' }], isError: true };
    notes.push(input.text);
    return { content: [{ type: 'text', text: `saved note ${notes.length}` }] };
  }
  if (name === 'list') return { content: [{ type: 'text', text: notes.join('\n') || '(no notes)' }] };
  return { content: [{ type: 'text', text: `unknown tool: ${name}` }], isError: true };
});

await server.connect(new StdioServerTransport());
