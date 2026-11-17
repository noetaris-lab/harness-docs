import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { saveOutput } from '../../_shared/capture.ts';

interface Manifest {
  name: string;
  version: string;
  type?: string;
  engines?: { node?: string };
  peerDependencies?: Record<string, string> | null;
  dependencies?: Record<string, string> | null;
}

const scope = join(dirname(fileURLToPath(import.meta.url)), '../../node_modules/@noetaris');
const manifests = readdirSync(scope)
  .sort()
  .map((folder) => JSON.parse(readFileSync(join(scope, folder, 'package.json'), 'utf8')) as Manifest);
const list = (record: Record<string, string> | null | undefined) =>
  Object.entries(record ?? {})
    .map(([name, range]) => `${name} ${range}`)
    .join(', ') || '-';

test('the installed versions, and what each package needs', () => {
  const versions = manifests.map((manifest) => `${manifest.name.padEnd(34)} ${manifest.version}`);
  const needs = manifests.flatMap((manifest) => [
    manifest.name,
    `  needs next to it: ${list(manifest.peerDependencies)}`,
    `  brings along:     ${list(manifest.dependencies)}`,
  ]);

  // Every package is ESM only and asks for the same Node.js.
  expect(new Set(manifests.map((manifest) => manifest.type))).toEqual(new Set(['module']));
  expect(new Set(manifests.map((manifest) => manifest.engines?.node))).toEqual(new Set(['>=22']));
  expect(manifests).toHaveLength(16);
  saveOutput(import.meta.url, 'versions', versions.join('\n'));
  saveOutput(import.meta.url, 'needs', needs.join('\n'));
});
