import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import type { Tool } from '@noetaris/harness-types';

// #region definitions
/** What the model sees: a name, a description and a JSON Schema for the input. */
const definitions: Tool[] = [
  {
    name: 'list_files',
    description: 'List the files and folders in a directory of the project.',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Directory, relative to the project root. Use "." for the root.' } },
      required: ['path'],
    },
  },
  {
    name: 'read_file',
    description: 'Read a text file of the project. Returns the content with line numbers.',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string', description: 'File path, relative to the project root.' } },
      required: ['path'],
    },
  },
  {
    name: 'grep',
    description: 'Search the project files for a text. Returns the matching lines as path:line: text.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string', description: 'The text to search for. Not a regular expression.' } },
      required: ['text'],
    },
  },
  // #region write-definitions
  {
    name: 'edit_file',
    description:
      'Change part of a file: replace old_text with new_text. old_text must appear exactly once in the file. Read the file first and copy old_text from it.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path, relative to the project root.' },
        old_text: { type: 'string', description: 'The exact text to replace, without line numbers.' },
        new_text: { type: 'string', description: 'The text to put in its place.' },
      },
      required: ['path', 'old_text', 'new_text'],
    },
  },
  {
    name: 'write_file',
    description: 'Create a file, or replace the whole content of a file. Use edit_file for a small change.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path, relative to the project root.' },
        content: { type: 'string', description: 'The full content of the file.' },
      },
      required: ['path', 'content'],
    },
  },
  // #endregion write-definitions
];
// #endregion definitions

// #region write-names
/** The tools that change files. */
const WRITE_TOOLS = new Set(['edit_file', 'write_file']);
// #endregion write-names

// #region skip
const SKIP = new Set(['node_modules', '.git', 'dist', '.coding-agent']);
// #endregion skip
const MAX_LINES = 400;
const MAX_MATCHES = 50;

// #region toolbox-type
/** The tools of one project folder. */
export interface Toolbox {
  definitions: Tool[];
  /** Runs one tool and returns its result as text. Throws when the call is not valid. */
  run(name: string, input: unknown): Promise<string>;
  /** Whether the person must allow each call of this tool. */
  needsPermission(name: string): boolean;
  /** Whether this tool changes the file named by `input.path`. */
  changesFile(name: string): boolean;
}
// #endregion toolbox-type

// #region toolbox
export function createTools(root: string, options: { readOnly?: boolean } = {}): Toolbox {
  const base = resolve(root);

  // Tools must not read outside the project folder.
  function inside(path: unknown): string {
    if (typeof path !== 'string') throw new Error('path must be a string');
    const full = resolve(base, path);
    if (full !== base && !full.startsWith(base + sep)) throw new Error(`path is outside the project: ${path}`);
    return full;
  }

  async function listFiles(input: { path?: unknown }): Promise<string> {
    const entries = await readdir(inside(input.path), { withFileTypes: true });
    const names = entries
      .filter((entry) => !SKIP.has(entry.name))
      .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
      .sort();
    return names.length > 0 ? names.join('\n') : '(empty)';
  }

  async function readFileTool(input: { path?: unknown }): Promise<string> {
    const lines = (await readFile(inside(input.path), 'utf8')).split('\n');
    const shown = lines.slice(0, MAX_LINES).map((line, i) => `${i + 1}: ${line}`);
    if (lines.length > MAX_LINES) shown.push(`(${lines.length - MAX_LINES} more lines not shown)`);
    return shown.join('\n');
  }

  async function grep(input: { text?: unknown }): Promise<string> {
    if (typeof input.text !== 'string' || input.text === '') {
      throw new Error('text must be a non-empty string');
    }
    const text = input.text;
    const matches: string[] = [];
    async function walk(dir: string): Promise<void> {
      for (const name of (await readdir(dir)).sort()) {
        if (SKIP.has(name) || matches.length >= MAX_MATCHES) continue;
        const full = join(dir, name);
        if ((await stat(full)).isDirectory()) {
          await walk(full);
          continue;
        }
        const lines = (await readFile(full, 'utf8')).split('\n');
        lines.forEach((line, i) => {
          if (line.includes(text) && matches.length < MAX_MATCHES) {
            matches.push(`${relative(base, full).split(sep).join('/')}:${i + 1}: ${line.trim()}`);
          }
        });
      }
    }
    await walk(base);
    return matches.length > 0 ? matches.join('\n') : 'no matches';
  }

  // #region write-tools
  async function editFile(input: { path?: unknown; old_text?: unknown; new_text?: unknown }): Promise<string> {
    const file = inside(input.path);
    if (typeof input.old_text !== 'string' || input.old_text === '') {
      throw new Error('old_text must be a non-empty string');
    }
    if (typeof input.new_text !== 'string') throw new Error('new_text must be a string');
    const before = await readFile(file, 'utf8');
    const count = before.split(input.old_text).length - 1;
    if (count === 0) throw new Error('old_text was not found in the file. Read the file and copy the exact text.');
    if (count > 1) throw new Error(`old_text appears ${count} times. Add more lines around it to make it unique.`);
    await writeFile(file, before.replace(input.old_text, () => input.new_text as string));
    return `edited ${input.path}`;
  }

  async function writeFileTool(input: { path?: unknown; content?: unknown }): Promise<string> {
    const file = inside(input.path);
    if (typeof input.content !== 'string') throw new Error('content must be a string');
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, input.content);
    return `wrote ${input.path}`;
  }
  // #endregion write-tools

  return {
    // A read-only toolbox does not offer the tools that change files.
    definitions: options.readOnly ? definitions.filter((tool) => !WRITE_TOOLS.has(tool.name)) : definitions,
    needsPermission: (name) => WRITE_TOOLS.has(name),
    changesFile: (name) => WRITE_TOOLS.has(name),
    run: async (name, input) => {
      const args = (input ?? {}) as Record<string, unknown>;
      if (options.readOnly && WRITE_TOOLS.has(name)) throw new Error(`unknown tool: ${name}`);
      switch (name) {
        case 'list_files':
          return listFiles(args);
        case 'read_file':
          return readFileTool(args);
        case 'grep':
          return grep(args);
        case 'edit_file':
          return editFile(args);
        case 'write_file':
          return writeFileTool(args);
        default:
          throw new Error(`unknown tool: ${name}`);
      }
    },
  };
}
// #endregion toolbox
