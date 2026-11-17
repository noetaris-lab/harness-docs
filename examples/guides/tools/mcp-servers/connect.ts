import { MCPClient } from '@noetaris/harness-mcp';
import type { AgentTool } from '../tool-loop/tool-loop.ts';

// #region stdio
/** Starts an MCP server as a child process and connects to it. */
export function connectStdio(command: string, args: string[]): Promise<MCPClient> {
  return MCPClient.fromStdio({ command, args });
}
// #endregion stdio

// #region http
/** Connects to an MCP server that is already running, over HTTP. */
export function connectHttp(url: string, token: string): Promise<MCPClient> {
  return MCPClient.fromHttp(url, { headers: { authorization: `Bearer ${token}` } });
}
// #endregion http

// #region call
/** Calls one tool of a server and returns its text. Throws when the tool reports an error. */
export async function callMcpTool(client: MCPClient, name: string, input: unknown): Promise<string> {
  const result = await client.callTool({ name, arguments: (input ?? {}) as Record<string, unknown> });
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
/**
 * The tools of one MCP server, in the shape the tool loop uses.
 * Each tool is named `<server>__<tool>`, so two servers can have tools with the same name.
 */
export function mcpTools(server: string, client: MCPClient): Record<string, AgentTool> {
  const tools: Record<string, AgentTool> = {};
  for (const tool of client.tools()) {
    const name = `${server}__${tool.name}`;
    tools[name] = {
      definition: { ...tool, name },
      // The server knows the tool by its own name, without the server part.
      run: (input) => callMcpTool(client, tool.name, input),
    };
  }
  return tools;
}
// #endregion tools
