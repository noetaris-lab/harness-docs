import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LocalFileSessionStore } from '@noetaris/harness-store';

// #region store
/** Sessions are saved inside the project, one file per session. */
export function createSessionStore(root: string): LocalFileSessionStore {
  const dir = join(root, '.coding-agent', 'sessions');
  // Make the folder now, so a path that cannot be created fails here and not at the first save.
  mkdirSync(dir, { recursive: true });
  // #region gitignore
  // Keep the agent's own files out of the project's git status.
  const ignore = join(root, '.coding-agent', '.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
  // #endregion gitignore
  return new LocalFileSessionStore({ dir });
}
// #endregion store
