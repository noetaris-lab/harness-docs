// #region types
import { MCPClient } from '@noetaris/harness-mcp';
import type { Tool } from '@noetaris/harness-types';
import type { Toolbox } from './tools.ts';

/** One MCP server that the agent starts as a child process. */
export interface McpServer {
  /** A short name. It becomes the first part of the tool names: `<name>__<tool>`. */
  name: string;
  command: string;
  args?: string[];
}

/** Tools that come from MCP servers. Close it when the program ends. */
export interface McpToolbox extends Toolbox {
  close(): Promise<void>;
}
// #endregion types

// #region connect
export async function connectMcp(servers: McpServer[]): Promise<McpToolbox> {
  const definitions: Tool[] = [];
  /** Which server owns a tool, and the tool's name on that server. */
  const routes = new Map<string, { client: MCPClient; tool: string }>();
  const clients: MCPClient[] = [];

  for (const server of servers) {
    // Starts the server process and asks it for its tools.
    const client = await MCPClient.fromStdio({ command: server.command, args: server.args ?? [] });
    clients.push(client);
    for (const tool of client.tools()) {
      const name = `${server.name}__${tool.name}`;
      definitions.push({ ...tool, name });
      routes.set(name, { client, tool: tool.name });
    }
  }
  // #endregion connect

  // #region call
  return {
    definitions,
    // The agent did not write these tools, so it asks before each call.
    needsPermission: () => true,
    changesFile: () => false,
    run: async (name, input) => {
      const route = routes.get(name);
      if (route === undefined) throw new Error(`unknown tool: ${name}`);
      const result = await route.client.callTool({
        name: route.tool,
        arguments: (input ?? {}) as Record<string, unknown>,
      });
      // An MCP result is a list of content parts. The agent keeps the text parts.
      const text = result.content
        .filter((part) => part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text)
        .join('\n');
      if (result.isError === true) throw new Error(text || 'the MCP tool failed');
      return text;
    },
    close: async () => {
      await Promise.all(clients.map((client) => client.disconnect()));
    },
  };
}
// #endregion call

// #region merge
/** One toolbox out of several. A tool call goes to the toolbox that has the tool. */
export function mergeTools(...boxes: Toolbox[]): Toolbox {
  const owner = (name: string): Toolbox => {
    const box = boxes.find((candidate) => candidate.definitions.some((tool) => tool.name === name));
    if (box === undefined) throw new Error(`unknown tool: ${name}`);
    return box;
  };
  return {
    definitions: boxes.flatMap((box) => box.definitions),
    needsPermission: (name) => owner(name).needsPermission(name),
    changesFile: (name) => owner(name).changesFile(name),
    run: (name, input) => owner(name).run(name, input),
  };
}
// #endregion merge
