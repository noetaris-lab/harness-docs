// Reads sample code and captured output for the <Snippet> and <Output>
// components. Every failure throws, so a missing file or region fails the
// site build instead of shipping an empty block.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';

const REGION_START = /^\s*(?:\/\/|#|<!--)\s*#region\s+([\w.-]+)\s*(?:-->)?\s*$/;
const REGION_END = /^\s*(?:\/\/|#|<!--)\s*#endregion\b.*$/;

/** The docs repo root: the nearest parent folder with a pnpm-workspace.yaml. */
export function findDocsRoot(from: string = process.cwd()): string {
  let dir = resolve(from);
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error(`Cannot find the docs root (pnpm-workspace.yaml) above ${from}`);
    }
    dir = parent;
  }
}

/** Reads a file given by a path relative to the docs root. */
export function readDocsFile(file: string, root: string = findDocsRoot()): string {
  if (isAbsolute(file)) {
    throw new Error(`Snippet path must be relative to the docs root: ${file}`);
  }
  const path = resolve(root, file);
  if (relative(root, path).startsWith('..')) {
    throw new Error(`Snippet path leaves the docs root: ${file}`);
  }
  if (!existsSync(path)) {
    throw new Error(`Snippet file not found: ${file}`);
  }
  return readFileSync(path, 'utf8');
}

function dedent(lines: string[]): string[] {
  const indents = lines
    .filter((line) => line.trim() !== '')
    .map((line) => line.match(/^[ \t]*/)![0].length);
  const cut = indents.length > 0 ? Math.min(...indents) : 0;
  return lines.map((line) => line.slice(cut));
}

function trimBlankEdges(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start]!.trim() === '') start += 1;
  while (end > start && lines[end - 1]!.trim() === '') end -= 1;
  return lines.slice(start, end);
}

/**
 * Returns the code to show.
 *
 * With `region`: the lines between `// #region <name>` and its matching
 * `// #endregion`, dedented. Without it: the whole file. Region marker lines
 * (also nested ones) never appear in the result.
 */
export function extractRegion(source: string, region?: string, label = 'source'): string {
  const lines = source.replace(/\r\n/g, '\n').split('\n');

  if (region === undefined) {
    const kept = lines.filter((line) => !REGION_START.test(line) && !REGION_END.test(line));
    return trimBlankEdges(kept).join('\n');
  }

  const kept: string[] = [];
  let depth = 0; // nesting depth inside the wanted region; 0 = outside
  let found = false;
  let closed = false;

  for (const line of lines) {
    const start = line.match(REGION_START);
    if (depth === 0) {
      if (start && start[1] === region) {
        if (found) throw new Error(`Region "${region}" appears twice in ${label}`);
        found = true;
        depth = 1;
      }
      continue;
    }
    if (start) {
      depth += 1;
      continue;
    }
    if (REGION_END.test(line)) {
      depth -= 1;
      if (depth === 0) closed = true;
      continue;
    }
    kept.push(line);
  }

  if (!found) throw new Error(`Region "${region}" not found in ${label}`);
  if (!closed) throw new Error(`Region "${region}" is never closed in ${label}`);
  const result = trimBlankEdges(dedent(kept));
  if (result.length === 0) throw new Error(`Region "${region}" is empty in ${label}`);
  return result.join('\n');
}

const LANGS: Record<string, string> = {
  '.ts': 'ts', '.mts': 'ts', '.tsx': 'tsx', '.js': 'js', '.mjs': 'js',
  '.json': 'json', '.yaml': 'yaml', '.yml': 'yaml', '.sh': 'bash',
  '.sql': 'sql', '.md': 'md', '.env': 'ini', '.toml': 'toml',
};

/** The highlight language for a file, from its extension. */
export function langOf(file: string): string {
  const base = file.split('/').pop() ?? file;
  if (base === 'Dockerfile') return 'docker';
  if (base.startsWith('.env')) return 'ini';
  return LANGS[extname(base)] ?? 'text';
}

/** Loads a snippet for a page. `file` is relative to the docs root. */
export function loadSnippet(file: string, region?: string, root?: string): string {
  return extractRegion(readDocsFile(file, root), region, file);
}

/** Loads a captured output file written by a test. */
export function loadOutput(file: string, root?: string): string {
  const text = readDocsFile(file, root).replace(/\r\n/g, '\n').replace(/\n+$/, '');
  if (text.trim() === '') throw new Error(`Output file is empty: ${file}`);
  return text;
}
