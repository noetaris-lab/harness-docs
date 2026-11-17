import { PostgresSessionStore } from '@noetaris/harness-store-postgres';
import pg from 'pg';

// #region postgres
/** A session store in PostgreSQL. Creates its tables the first time. */
export async function createPostgresStore(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  const store = new PostgresSessionStore({ pool });
  // #region migrate
  // Two workers that start at the same moment both try to create the tables, and PostgreSQL
  // lets only one win each time (error 23505). Wait a little and try again.
  for (let tries = 1; ; tries += 1) {
    try {
      await store.migrate();
      break;
    } catch (error) {
      if ((error as { code?: string }).code !== '23505' || tries >= 5) throw error;
      await new Promise((done) => setTimeout(done, 200 * tries));
    }
  }
  // #endregion migrate
  return { store, close: () => pool.end() };
}
// #endregion postgres
