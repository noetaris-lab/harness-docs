import { createInterface } from 'node:readline';
import { chat } from './chat.ts';
import { pickModel } from './pick-model.ts';

const model = await pickModel();

const terminal = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
const lines = terminal[Symbol.asyncIterator]();
// With piped input the terminal closes as soon as the input ends.
let closed = false;
terminal.once('close', () => {
  closed = true;
});

console.log('Coding agent. Type a question, or /exit to quit.');
await chat(
  {
    ask: async () => {
      if (!closed) terminal.prompt();
      const next = await lines.next();
      return next.done ? null : next.value;
    },
    print: (text) => console.log(`\n${text}\n`),
  },
  model,
);
terminal.close();
