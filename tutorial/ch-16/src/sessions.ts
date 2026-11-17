import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRecorder, LocalFileTraceStore } from '@noetaris/harness-recorder';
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

// #region recorder
/** Where the steps of every run are recorded, next to the sessions. */
export function createTraceStore(root: string): LocalFileTraceStore {
  const dir = join(root, '.coding-agent', 'traces');
  mkdirSync(dir, { recursive: true });
  return new LocalFileTraceStore({ dir });
}

/**
 * An observer that records each step of each run: its name, how it ended, and the update it
 * returned. Call `flush()` before the program ends.
 */
export function createRunRecorder(root: string) {
  return createRecorder(createTraceStore(root), { level: 'record' });
}
// #endregion recorder
