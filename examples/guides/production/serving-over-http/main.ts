// #region main
import { LocalFileSessionStore } from '@noetaris/harness-store';
import { pickModel } from './pick-model.ts';
import { serve } from './server.ts';

const port = Number(process.env.PORT ?? 3000);
// Sessions are saved as files in ./sessions, so they survive a restart.
export const server = serve(await pickModel(), new LocalFileSessionStore({ dir: './sessions' }), port);
console.log(`listening on http://localhost:${port}`);
// #endregion main
