// Helpers for tests: capture what a sample prints, and save it to the file a
// page embeds with <Output>.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format } from 'node:util';

/**
 * Runs `fn` and returns everything it wrote with `console.log`,
 * `console.info`, `console.warn`, `console.error` or `process.stdout.write`.
 */
export async function captureOutput(fn: () => unknown | Promise<unknown>): Promise<string> {
  let text = '';
  const methods = ['log', 'info', 'warn', 'error'] as const;
  const saved = methods.map((m) => console[m]);
  const savedWrite = process.stdout.write;
  for (const m of methods) {
    console[m] = (...args: unknown[]) => {
      text += `${format(...args)}\n`;
    };
  }
  process.stdout.write = ((chunk: string | Uint8Array) => {
    text += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    return true;
  }) as typeof process.stdout.write;
  try {
    await fn();
  } finally {
    methods.forEach((m, i) => {
      console[m] = saved[i]!;
    });
    process.stdout.write = savedWrite;
  }
  return text;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * Makes output stable between runs: each distinct UUID becomes `<id-1>`,
 * `<id-2>`, … in order of first appearance.
 */
export function stableIds(text: string): string {
  const seen = new Map<string, string>();
  return text.replace(UUID, (id) => {
    const key = id.toLowerCase();
    if (!seen.has(key)) seen.set(key, `<id-${seen.size + 1}>`);
    return seen.get(key)!;
  });
}

/**
 * Saves captured output next to the calling test, as `<name>.out.txt`.
 * Pass `import.meta.url`. The file is written only when its content changed,
 * so a test run leaves the git tree clean when nothing changed.
 */
export function saveOutput(testUrl: string, name: string, text: string): string {
  const file = join(dirname(fileURLToPath(testUrl)), `${name}.out.txt`);
  const next = text.endsWith('\n') ? text : `${text}\n`;
  if (next.trim() === '') throw new Error(`Refusing to save empty output: ${file}`);
  if (!existsSync(file) || readFileSync(file, 'utf8') !== next) writeFileSync(file, next);
  return file;
}
