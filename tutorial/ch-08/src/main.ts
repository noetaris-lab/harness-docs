import { createInterface } from 'node:readline';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chat } from './chat.ts';
import { connectMcp, type McpServer } from './mcp.ts';
import { pickModel } from './pick-model.ts';

const model = await pickModel();
// #region helper-model
// The helper agents can use a smaller model: set HARNESS_HELPER_MODEL. Default: the main model.
const helperModel = process.env.HARNESS_HELPER_MODEL
  ? await pickModel({ ...process.env, HARNESS_MODEL: process.env.HARNESS_HELPER_MODEL })
  : model;
// #endregion helper-model
// The project the agent works in: the first argument, or the current folder.
const root = process.argv[2] ?? process.cwd();
// The session to continue: the second argument. Without it, a new session starts.
const sessionId = process.argv[3];

// #region mcp
// MCP servers are listed in <project>/.coding-agent/mcp.json. The file is optional.
const configFile = join(root, '.coding-agent', 'mcp.json');
const servers: McpServer[] = existsSync(configFile)
  ? (JSON.parse(readFileSync(configFile, 'utf8')) as { servers: McpServer[] }).servers
  : [];
const mcp = await connectMcp(servers);
if (servers.length > 0) {
  console.log(`MCP tools: ${mcp.definitions.map((tool) => tool.name).join(', ')}`);
}
// #endregion mcp

const terminal = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
const lines = terminal[Symbol.asyncIterator]();
// With piped input the terminal closes as soon as the input ends.
let closed = false;
terminal.once('close', () => {
  closed = true;
});

async function nextLine(prompt: string): Promise<string | null> {
  if (!closed) {
    terminal.setPrompt(prompt);
    terminal.prompt();
  }
  const next = await lines.next();
  return next.done ? null : next.value;
}

// #region ctrl-c
// Ctrl+C stops the turn that is running. When no turn is running, it ends the program.
let cancel: () => boolean = () => false;
terminal.on('SIGINT', () => {
  if (!cancel()) terminal.close();
});
// #endregion ctrl-c

console.log(`Coding agent in ${root}. Type a question, /rewind to undo, or /exit to quit. Ctrl+C stops a turn.`);
await chat(
  {
    ask: () => nextLine('> '),
    // #region confirm
    confirm: async (question) => {
      const answer = await nextLine(`${question} [y/n] `);
      return answer === null ? null : answer.trim().toLowerCase().startsWith('y');
    },
    // #endregion confirm
    print: (text) => console.log(`\n${text}\n`),
    note: (text) => console.log(text),
    onCancel: (handler) => {
      cancel = handler;
    },
  },
  model,
  root,
  sessionId,
  [mcp],
  helperModel,
);
terminal.close();
// Stops the server processes.
await mcp.close();
