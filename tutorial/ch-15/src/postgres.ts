import { PostgresSessionStore } from '@noetaris/harness-store-postgres';
import pg from 'pg';

// #region postgres
/** A session store in PostgreSQL. Creates its tables the first time. */
export async function createPostgresStore(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  const store = new PostgresSessionStore({ pool });
  await store.migrate();
  return { store, close: () => pool.end() };
}
// #endregion postgres
