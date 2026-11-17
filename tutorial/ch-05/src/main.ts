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
);
terminal.close();
