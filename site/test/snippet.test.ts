import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import {
  diffText,
  extractRegion,
  findDocsRoot,
  langOf,
  loadOutput,
  loadSnippet,
} from '../src/lib/snippet';

const here = dirname(fileURLToPath(import.meta.url));
const root = findDocsRoot(here);
const sample = 'site/test/fixtures/sample.ts';

describe('extractRegion', () => {
  test('cuts a region, dedents it and drops nested markers', () => {
    expect(loadSnippet(sample, 'inner', root)).toBe('const sum = a + b;');
    expect(loadSnippet(sample, 'outer', root)).toBe(
      [
        'export function add(a: number, b: number): number {',
        '  const sum = a + b;',
        '  return sum;',
        '}',
      ].join('\n'),
    );
  });

  test('returns the whole file without markers when no region is given', () => {
    const code = loadSnippet(sample, undefined, root);
    expect(code).toContain("import { strict as assert } from 'node:assert';");
    expect(code).toContain('assert.equal(add(1, 2), 3);');
    expect(code).not.toContain('#region');
    expect(code).not.toContain('#endregion');
  });

  test('throws on a missing region', () => {
    expect(() => loadSnippet(sample, 'nope', root)).toThrow(/Region "nope" not found/);
  });

  test('throws on an unclosed, a duplicate and an empty region', () => {
    expect(() => extractRegion('// #region a\nx', 'a')).toThrow(/never closed/);
    expect(() =>
      extractRegion('// #region a\nx\n// #endregion\n// #region a\ny\n// #endregion', 'a'),
    ).toThrow(/appears twice/);
    expect(() => extractRegion('// #region a\n\n// #endregion', 'a')).toThrow(/is empty/);
  });

  test('reads regions in yaml and shell comments', () => {
    expect(extractRegion('# #region db\nimage: postgres\n# #endregion', 'db')).toBe(
      'image: postgres',
    );
  });
});

describe('files', () => {
  test('throws on a missing file and on a path outside the docs root', () => {
    expect(() => loadSnippet('examples/does-not-exist.ts', undefined, root)).toThrow(
      /Snippet file not found/,
    );
    expect(() => loadSnippet('../core/package.json', undefined, root)).toThrow(
      /leaves the docs root/,
    );
  });

  test('finds the docs root from a nested folder', () => {
    expect(root).toBe(join(here, '..', '..'));
  });

  test('picks the highlight language from the file name', () => {
    expect(langOf('a/b/agent.ts')).toBe('ts');
    expect(langOf('docker-compose.yml')).toBe('yaml');
    expect(langOf('tutorial/ch-15/Dockerfile')).toBe('docker');
    expect(langOf('.env.example')).toBe('ini');
    expect(langOf('notes.unknown')).toBe('text');
  });
});

describe('loadOutput', () => {
  test('returns the captured text without trailing blank lines', () => {
    expect(loadOutput('site/test/fixtures/sample.out.txt', root)).toBe('hello\nworld');
  });

  test('throws on an empty or missing output file', () => {
    expect(() => loadOutput('site/test/fixtures/empty.out.txt', root)).toThrow(/is empty/);
    expect(() => loadOutput('site/test/fixtures/none.out.txt', root)).toThrow(/not found/);
  });
});

describe('diffText', () => {
  const before = ['// #region a', 'one', 'two', 'three', '// #endregion a', 'four', 'five', 'six', 'seven', 'eight', 'nine'].join('\n');
  const after = ['one', 'TWO', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].join('\n');

  test('marks removed and added lines and drops region markers', () => {
    expect(diffText(before, after, { context: 1 })).toBe(
      [' one', '-two', '+TWO', ' three', ' …', ' nine', '+ten'].join('\n'),
    );
  });

  test('keeps only the hunks that are asked for', () => {
    expect(diffText(before, after, { context: 0, hunks: [2] })).toBe([' …', '+ten'].join('\n'));
    expect(() => diffText(before, after, { context: 0, hunks: [3] })).toThrow(/Hunk 3 not found/);
  });

  test('throws when nothing changed', () => {
    expect(() => diffText(before, before)).toThrow(/No difference/);
  });
});
