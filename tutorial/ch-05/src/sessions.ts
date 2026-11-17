import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { LocalFileSessionStore } from '@noetaris/harness-store';

// #region store
/** Sessions are saved inside the project, one file per session. */
export function createSessionStore(root: string): LocalFileSessionStore {
  const dir = join(root, '.coding-agent', 'sessions');
  // The store does not create its folder.
  mkdirSync(dir, { recursive: true });
  return new LocalFileSessionStore({ dir });
}
// #endregion store
