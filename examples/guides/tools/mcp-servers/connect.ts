// #region imports
import { MCPClient, MCPManager } from '@noetaris/harness-mcp';
import type { LLM } from '@noetaris/harness-types';
import { createToolAgent, weatherTools, type AgentTool } from '../tool-loop/tool-loop.ts';
// #endregion imports

// #region stdio
/** Starts an MCP server as a child process and connects to it. With a prefix, its tools are named `<prefix>__<tool>`. */
export function connectStdio(command: string, args: string[], prefix?: string): Promise<MCPClient> {
  return MCPClient.fromStdio({ command, args, prefix });
}
// #endregion stdio

// #region http
/** Connects to an MCP server that is already running, over HTTP. */
export function connectHttp(url: string, token: string): Promise<MCPClient> {
  return MCPClient.fromHttp(url, { headers: { authorization: `Bearer ${token}` } });
}
// #endregion http

// #region call
/** One server, or several servers behind a manager. Both list tools and call them by name. */
export type McpSource = MCPClient | MCPManager;

/** Calls one tool by the name it has in `tools()` and returns its text. Throws when the tool reports an error. */
export async function callMcpTool(source: McpSource, name: string, input: unknown): Promise<string> {
  const result = await source.callTool({ name, arguments: (input ?? {}) as Record<string, unknown> });
  // The result is a list of content parts. Keep the text parts.
  const text = result.content
    .filter((part) => part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n');
  if (result.isError === true) throw new Error(text || 'the MCP tool failed');
  return text;
}
// #endregion call

// #region tools
/** The MCP tools of a client or a manager, in the shape the tool loop uses. */
export function mcpTools(source: McpSource): Record<string, AgentTool> {
  const tools: Record<string, AgentTool> = {};
  for (const tool of source.tools()) {
    tools[tool.name] = {
      definition: tool,
      // The name the model uses is the name the call takes. Nothing is added or removed.
      run: (input) => callMcpTool(source, tool.name, input),
    };
  }
  return tools;
}
// #endregion tools

// #region together
/** One run with local tools and the tools of an MCP server: connect, run, disconnect. */
export async function askWithNotes(model: LLM, question: string, command: string, args: string[]) {
  const client = await connectStdio(command, args, 'notes');
  try {
    const tools = { ...weatherTools, ...mcpTools(client) };
    console.log(Object.keys(tools).join('\n'));

    const agent = createToolAgent(model, tools);
    return await agent.run({ messages: [{ role: 'user', content: question }] }, {});
  } finally {
    // Closes the connection, and stops the server that was started as a child process.
    await client.disconnect();
  }
}
// #endregion together

// #region manager
/** Two servers behind one manager. A call goes to the server that lists the tool. */
export async function connectTwo(command: string, args: string[]) {
  const clients = [await connectStdio(command, args, 'work'), await connectStdio(command, args, 'home')];
  // Keep the clients: the manager has no method that closes all its servers.
  return { manager: new MCPManager(clients), clients };
}

/** Closes every connection, and stops the servers that were started as child processes. */
export async function closeAll(clients: MCPClient[]): Promise<void> {
  await Promise.all(clients.map((client) => client.disconnect()));
}
// #endregion manager

// #region rediscover
/**
 * A manager that lists the tools of its servers again each time a run starts.
 * Pass the observer to `createAgent` for every run, or to `agent.run` for one run.
 */
export function refreshingManager(clients: MCPClient[]) {
  const manager = new MCPManager(clients, {
    rediscover: 'per-session',
    // A listing that fails keeps the last list. Without this option the error is dropped.
    onRediscoverError: (error) => console.error('MCP tools could not be listed again:', error.message),
  });
  return { manager, observer: manager.observer() };
}
// #endregion rediscover
