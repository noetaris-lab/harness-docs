import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { LocalFileSessionStore } from '@noetaris/harness-store';

// #region store
/** Sessions are saved inside the project, one file per session. */
export function createSessionStore(root: string): LocalFileSessionStore {
  const dir = join(root, '.coding-agent', 'sessions');
  // Make the folder now, so a path that cannot be created fails here and not at the first save.
  mkdirSync(dir, { recursive: true });
  return new LocalFileSessionStore({ dir });
}
// #endregion store
