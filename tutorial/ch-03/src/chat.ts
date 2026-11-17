import type { LLM, Message, ToolCallEvent } from '@noetaris/harness-types';
import { createCodingAgent } from './agent.ts';

/** How the chat talks to the person: the terminal in `main.ts`, a script in tests. */
export interface ChatIO {
  /** Returns the next line the person typed, or `null` when the input ended. */
  ask(): Promise<string | null>;
  /** Prints an answer. */
  print(text: string): void;
  /** Prints one short progress line. */
  note(text: string): void;
}

// #region describe
/** A tool input on one line. Long values, such as file content, are cut. */
function describe(input: unknown): string {
  return JSON.stringify(input, (_key, value) =>
    typeof value === 'string' && value.length > 60 ? `${value.slice(0, 57)}...` : value,
  );
}
// #endregion describe

// #region chat
export async function chat(io: ChatIO, model: LLM, root: string = process.cwd()): Promise<void> {
  const agent = createCodingAgent(root);
  // The whole conversation lives in this variable, for as long as the program runs.
  let messages: Message[] = [];

  for (;;) {
    const line = await io.ask();
    if (line === null || line.trim() === '/exit') break;
    if (line.trim() === '') continue;

    // #region turn
    const outcome = await agent.run(
      { messages: [...messages, { role: 'user', content: line }] },
      {
        model,
        // Called each time a step emits the event "tool.call".
        listeners: {
          'tool.call': (payload: unknown) => {
            const call = payload as ToolCallEvent;
            io.note(`[tool] ${call.toolName} ${describe(call.input)}`);
          },
        },
      },
    );
    // #endregion turn

    // #region outcome
    if (outcome.signal === '$error') {
      const error = outcome.state.$error as Error;
      io.print(`error: ${error.message}`);
      continue;
    }
    messages = outcome.state.messages as Message[];
    // #endregion outcome

    // #region report
    if (outcome.signal === 'too_many_rounds') {
      io.print('Stopped: the agent used too many tool rounds. Ask again to let it continue.');
      continue;
    }
    const last = messages.at(-1);
    io.print(last?.role === 'assistant' ? (last.content ?? '') : '');
    const changedFiles = outcome.state.changedFiles as string[];
    if (changedFiles.length > 0) io.note(`[changed] ${changedFiles.join(', ')}`);
    // #endregion report
  }
}
// #endregion chat
