// #region types
import { MCPClient, MCPManager } from '@noetaris/harness-mcp';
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
  const clients: MCPClient[] = [];
  for (const server of servers) {
    // Starts the server process and asks it for its tools. The prefix names them `<name>__<tool>`.
    clients.push(await MCPClient.fromStdio({ command: server.command, args: server.args ?? [], prefix: server.name }));
  }
  // The manager lists the tools of all servers, and sends each call to the server that has the tool.
  const manager = new MCPManager(clients);
  // #endregion connect

  // #region call
  return {
    definitions: manager.tools(),
    // The agent did not write these tools, so it asks before each call.
    needsPermission: () => true,
    changesFile: () => false,
    run: async (name, input) => {
      // The name is the one from `manager.tools()`, as the model wrote it in its tool call.
      const result = await manager.callTool({ name, arguments: (input ?? {}) as Record<string, unknown> });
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
  // The toolbox that has the tool. Undefined for a name that no toolbox has.
  const owner = (name: string): Toolbox | undefined =>
    boxes.find((candidate) => candidate.definitions.some((tool) => tool.name === name));
  return {
    definitions: boxes.flatMap((box) => box.definitions),
    // The two questions never throw. For an unknown name they answer no, and `run` reports it.
    needsPermission: (name) => owner(name)?.needsPermission(name) ?? false,
    changesFile: (name) => owner(name)?.changesFile(name) ?? false,
    run: async (name, input) => {
      const box = owner(name);
      if (box === undefined) throw new Error(`unknown tool: ${name}`);
      return box.run(name, input);
    },
  };
}
// #endregion merge
