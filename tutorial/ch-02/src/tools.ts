// #region imports
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import type { Tool } from '@noetaris/harness-types';
// #endregion imports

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
];
// #endregion definitions

// #region limits
const SKIP = new Set(['node_modules', '.git', 'dist']);
const MAX_LINES = 400;
const MAX_MATCHES = 50;

/** The tools of one project folder. */
export interface Toolbox {
  definitions: Tool[];
  /** Runs one tool and returns its result as text. Throws when the call is not valid. */
  run(name: string, input: unknown): Promise<string>;
}
// #endregion limits

// #region toolbox
export function createTools(root: string): Toolbox {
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

  return {
    definitions,
    run: async (name, input) => {
      const args = (input ?? {}) as Record<string, unknown>;
      switch (name) {
        case 'list_files':
          return listFiles(args);
        case 'read_file':
          return readFileTool(args);
        case 'grep':
          return grep(args);
        default:
          throw new Error(`unknown tool: ${name}`);
      }
    },
  };
}
// #endregion toolbox
