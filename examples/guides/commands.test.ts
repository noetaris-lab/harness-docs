import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const scripts = ['./observability/commands.sh', './testing/commands.sh', './debugging/commands.sh', './persistence/postgres/commands.sh', './tools/mcp-servers/commands.sh', './production/serving-over-http/commands.sh'];

test('every package in the install commands is installed for the samples', () => {
  const manifest = JSON.parse(read('../package.json')) as { dependencies: Record<string, string>; devDependencies?: Record<string, string> };
  // The test runner is installed once, at the workspace root.
  const workspace = JSON.parse(read('../../package.json')) as { devDependencies?: Record<string, string> };
  const installed = [
    ...Object.keys(manifest.dependencies),
    ...Object.keys(manifest.devDependencies ?? {}),
    ...Object.keys(workspace.devDependencies ?? {}),
  ];

  for (const script of scripts) {
    const installLines = read(script)
      .replace(/\\\n/g, ' ')
      .split('\n')
      .filter((line) => line.startsWith('pnpm add'));
    const named = installLines.flatMap((line) => line.split(/\s+/).filter((word) => /^(@[a-z-]+\/)?[a-z][a-z-]*$/.test(word) && !['pnpm', 'add'].includes(word)));
    expect(named.length, script).toBeGreaterThan(0);
    for (const name of named) expect(installed, `${name} in ${script}`).toContain(name);
  }
});

test('the CLI commands on the page are the ones the CLI test runs', () => {
  const page = read('./debugging/commands.sh');
  const cliTest = read('./debugging/harness-cli/cli.test.ts');

  // The same session, input and playback commands.
  for (const part of ["'debug', '--session', 'debug-order-1'", `'{"items":["tea","cup","pot"]}'`, "'state after 1 total', 'bogus'"]) {
    expect(cliTest).toContain(part);
  }
  expect(page).toContain(`--input '{"items":["tea","cup","pot"]}'`);
  expect(page).toContain("'state after 1 total' 'bogus'");
});
