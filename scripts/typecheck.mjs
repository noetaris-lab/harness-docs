// Type-checks every sample project: examples/ and each tutorial chapter.
// A project is any of those folders that has a tsconfig.json.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tutorialDir = join(root, 'tutorial');
const projects = [
  join(root, 'examples'),
  ...(existsSync(tutorialDir)
    ? readdirSync(tutorialDir).sort().map((name) => join(tutorialDir, name))
    : []),
].filter((dir) => existsSync(join(dir, 'tsconfig.json')));

let failed = 0;
for (const dir of projects) {
  const label = dir.slice(root.length + 1);
  const result = spawnSync('pnpm', ['exec', 'tsc', '--noEmit', '-p', dir], {
    cwd: root,
    stdio: 'inherit',
  });
  if (result.status === 0) {
    console.log(`typecheck ok    ${label}`);
  } else {
    console.error(`typecheck FAILED ${label}`);
    failed += 1;
  }
}

if (failed > 0) process.exit(1);
console.log(`typecheck: ${projects.length} project(s) passed`);
