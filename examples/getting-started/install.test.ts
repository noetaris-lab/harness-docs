import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('every package in the install commands is installed for the samples', () => {
  const script = read('./install.sh');
  const named = [...script.matchAll(/@noetaris\/[a-z-]+/g)].map((m) => m[0]);
  const installed = Object.keys(JSON.parse(read('../package.json')).dependencies);

  expect(named.length).toBeGreaterThan(0);
  for (const name of named) expect(installed).toContain(name);
});

test('the install commands name the providers that pickModel knows', () => {
  const script = read('./install.sh');
  const helper = read('../_shared/pick-model.ts');
  const providers = [...helper.matchAll(/case '([a-z]+)':/g)].map((m) => m[1]);

  expect(providers).toEqual(['anthropic', 'openai', 'google', 'ollama']);
  for (const provider of providers) {
    expect(script).toContain(`HARNESS_PROVIDER=${provider}`);
    expect(script).toContain(`# #region ${provider}`);
  }
});
