// Test helpers: a scripted person at the terminal, and the transcript file
// that the tutorial page shows.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LLMResponse, ToolCall } from '@noetaris/harness-types';
import type { ChatIO } from '../src/chat.ts';

// #region responses
/** A final text answer from the mock model. */
export function say(text: string): LLMResponse {
  return { text, toolCalls: [], stopReason: 'end', usage: { inputTokens: 10, outputTokens: 5 } };
}

/** A response that asks for tool calls. Ids are `call-1`, `call-2`, … in order. */
let nextCallId = 0;
export function useTools(...calls: Array<Pick<ToolCall, 'name' | 'input'>>): LLMResponse {
  return {
    text: '',
    toolCalls: calls.map((call) => ({ id: `call-${(nextCallId += 1)}`, ...call })),
    stopReason: 'tool_use',
    usage: { inputTokens: 10, outputTokens: 5 },
  };
}

// #endregion responses

// #region terminal
/**
 * A person who types `lines`, then closes the input. A line is used for the next question
 * of the chat, whether it is the prompt or a yes/no question. Records the whole session.
 */
export function scriptedTerminal(lines: string[]): ChatIO & { transcript: string; pressCtrlC(): boolean } {
  const queue = [...lines];
  let cancel: () => boolean = () => false;
  const io = {
    transcript: '',
    ask: async () => {
      const line = queue.shift() ?? null;
      if (line !== null) io.transcript += `> ${line}\n`;
      return line;
    },
    confirm: async (question: string) => {
      const line = queue.shift() ?? null;
      if (line === null) {
        io.transcript += `${question} [y/n] (the program is closed here)\n`;
        return null;
      }
      io.transcript += `${question} [y/n] ${line}\n`;
      return line.startsWith('y');
    },
    print: (text: string) => {
      io.transcript += `\n${text}\n\n`;
    },
    note: (text: string) => {
      io.transcript += `${text}\n`;
    },
    onCancel: (handler: () => boolean) => {
      cancel = handler;
    },
    pressCtrlC: () => {
      io.transcript += '^C\n';
      return cancel();
    },
  };
  return io;
}

// #endregion terminal

/** Saves a transcript next to the tests. Writes only when the content changed. */
export function saveTranscript(name: string, text: string): void {
  const file = new URL(`./${name}.out.txt`, import.meta.url);
  const next = `${text.trimEnd()}\n`;
  if (!existsSync(file) || readFileSync(file, 'utf8') !== next) writeFileSync(file, next);
}

/** A fresh copy of the fixture project in a temp folder, safe to change. */
export function copyOfProject(): string {
  const dir = mkdtempSync(join(tmpdir(), 'coding-agent-'));
  cpSync(fileURLToPath(new URL('./fixtures/project', import.meta.url)), dir, { recursive: true });
  return dir;
}

/** A copy of the fixture project that is a git repository with one commit. */
export function copyOfProjectWithGit(): string {
  const dir = copyOfProject();
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  git('init', '--quiet', '--initial-branch=main');
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--quiet', '-m', 'Add the shop');
  return dir;
}

/** How to start the chapter's git MCP server for one folder. */
export function gitServer(folder: string) {
  const script = fileURLToPath(new URL('../mcp-servers/git.ts', import.meta.url));
  return { name: 'git', command: process.execPath, args: ['--import', 'tsx', script, folder] };
}

/**
 * The script of a turn that goes wrong: the model tries an edit whose old_text is not in the
 * file, gets the tool's error, and then claims that it fixed the bug.
 */
export function badRun(): LLMResponse[] {
  return [
    useTools({
      name: 'edit_file',
      input: { path: 'src/cart.ts', old_text: 'sum = sum + item.price', new_text: 'sum += item.price * item.quantity' },
    }),
    say('Fixed. `total` now multiplies each price by the quantity.'),
  ];
}
