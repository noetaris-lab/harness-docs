import type { LLM, Message } from '@noetaris/harness-types';
import { agent } from './agent.ts';

/** How the chat talks to the person: the terminal in `main.ts`, a script in tests. */
export interface ChatIO {
  /** Returns the next line the person typed, or `null` when the input ended. */
  ask(): Promise<string | null>;
  print(text: string): void;
}

// #region chat
export async function chat(io: ChatIO, model: LLM): Promise<void> {
  // The whole conversation lives in this variable, for as long as the program runs.
  let messages: Message[] = [];

  for (;;) {
    const line = await io.ask();
    if (line === null || line.trim() === '/exit') break;
    if (line.trim() === '') continue;

    // #region turn
    const outcome = await agent.run(
      { messages: [...messages, { role: 'user', content: line }] },
      { model },
    );
    // #endregion turn

    // #region outcome
    if (outcome.signal === '$error') {
      const error = outcome.state.$error as Error;
      io.print(`error: ${error.message}`);
      continue;
    }
    messages = outcome.state.messages as Message[];
    const last = messages.at(-1);
    io.print(last?.role === 'assistant' ? (last.content ?? '') : '');
    // #endregion outcome
  }
}
// #endregion chat
