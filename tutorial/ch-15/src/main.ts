import { createInterface } from 'node:readline';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chat } from './chat.ts';
import { connectMcp, type McpServer } from './mcp.ts';
import { pickModel } from './pick-model.ts';
import { withFallback, withRetry, withTimeout } from './resilient.ts';
import { startTracing } from './tracing.ts';

// #region resilient
/** A model call that takes longer than this is cut and tried again. */
const CALL_TIMEOUT_MS = 120_000;

const describeError = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** One provider's model, with a time limit and retries. */
async function reliable(env: NodeJS.ProcessEnv) {
  return withRetry(withTimeout(await pickModel(env), CALL_TIMEOUT_MS), {
    onRetry: ({ attempt, error }) => console.log(`[model] try ${attempt} after: ${describeError(error)}`),
  });
}

let model = await reliable(process.env);
// A second provider to use when the first one keeps failing. Optional.
if (process.env.HARNESS_FALLBACK_PROVIDER && process.env.HARNESS_FALLBACK_MODEL) {
  const backup = await reliable({
    ...process.env,
    HARNESS_PROVIDER: process.env.HARNESS_FALLBACK_PROVIDER,
    HARNESS_MODEL: process.env.HARNESS_FALLBACK_MODEL,
  });
  model = withFallback(model, backup, (error) =>
    console.log(`[model] using the fallback model after: ${describeError(error)}`),
  );
}
// #endregion resilient
// #region helper-model
// The helper agents can use a smaller model: set HARNESS_HELPER_MODEL. Default: the main model.
const helperModel = process.env.HARNESS_HELPER_MODEL
  ? await reliable({ ...process.env, HARNESS_MODEL: process.env.HARNESS_HELPER_MODEL })
  : model;
// #endregion helper-model
// The project the agent works in: the first argument, or the current folder.
const root = process.argv[2] ?? process.cwd();
// The session to continue: the second argument. Without it, a new session starts.
const sessionId = process.argv[3];

// #region tracing
// Tracing is on when an OTLP endpoint is set, for example http://localhost:4318.
const tracing = process.env.OTEL_EXPORTER_OTLP_ENDPOINT ? startTracing() : undefined;
// #endregion tracing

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
  tracing?.observer,
);
terminal.close();
// Stops the server processes.
await mcp.close();
// Send the last spans before the program ends.
await tracing?.shutdown();
