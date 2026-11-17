import { createInterface } from 'node:readline';
import { chat } from './chat.ts';
import { pickModel } from './pick-model.ts';

const model = await pickModel();
// The project the agent works in: the first argument, or the current folder.
const root = process.argv[2] ?? process.cwd();
// The session to continue: the second argument. Without it, a new session starts.
const sessionId = process.argv[3];

const terminal = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
const lines = terminal[Symbol.asyncIterator]();
// With piped input the terminal closes as soon as the input ends.
let closed = false;
terminal.once('close', () => {
  closed = true;
});

console.log(`Coding agent in ${root}. Type a question, /rewind to undo a turn, or /exit to quit.`);
await chat(
  {
    ask: async () => {
      if (!closed) terminal.prompt();
      const next = await lines.next();
      return next.done ? null : next.value;
    },
    print: (text) => console.log(`\n${text}\n`),
    note: (text) => console.log(text),
  },
  model,
  root,
  sessionId,
);
terminal.close();
