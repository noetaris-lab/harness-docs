import { createGitHubClient } from './github.ts';
import { pickModel } from './pick-model.ts';
import { createPostgresStore } from './postgres.ts';
import { createScriptedModel } from './scripted-model.ts';
import { createWorker } from './worker.ts';

const port = Number(process.env.PORT ?? 4020);
const root = process.env.WORKSPACE ?? process.cwd();
const githubUrl = process.env.GITHUB_URL ?? 'http://localhost:4010';
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('set DATABASE_URL, for example postgres://agent:agent@localhost:5432/agent');

// HARNESS_PROVIDER=scripted uses the built-in stand-in model of the simulation.
const model = process.env.HARNESS_PROVIDER === 'scripted' ? createScriptedModel() : await pickModel();
const { store, close } = await createPostgresStore(databaseUrl);
const worker = createWorker({ root, store, model, github: createGitHubClient(githubUrl) });

const server = worker.server().listen(port, () => {
  console.log(`worker on port ${port}, repository in ${root}, GitHub at ${githubUrl}`);
});

// Finish cleanly when the container stops.
process.on('SIGTERM', () => {
  server.close(() => void close().then(() => process.exit(0)));
});
