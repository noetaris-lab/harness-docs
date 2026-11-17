import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { InMemorySessionStore } from '@noetaris/harness-store';
import type { LLM } from '@noetaris/harness-types';
import { afterEach, expect, test } from 'vitest';
import { createFakeGitHub } from '../fake-github/server.ts';
import { runSimulation } from '../sim.ts';
import { createGitHubClient } from '../src/github.ts';
import { createScriptedModel } from '../src/scripted-model.ts';
import { createWorker } from '../src/worker.ts';
import { copyOfProject, saveTranscript } from './support.ts';

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise((done) => (server.closeAllConnections(), server.close(done)))),
  );
});
const listen = (server: Server, port = 0): Promise<number> =>
  new Promise((done) => {
    servers.push(server);
    server.listen(port, '127.0.0.1', () => done((server.address() as AddressInfo).port));
  });

test('a second worker continues a turn from the last finished step when the first one dies', async () => {
  const root = copyOfProject();
  // One store for both workers, as PostgreSQL is in the real setup. This store has no claims,
  // so this test shows the checkpoints; the test below shows the claims.
  const store = new InMemorySessionStore();
  const scripted = createScriptedModel();
  const calls: string[] = [];
  let dead = false;
  // Worker A's model never answers its second call: the worker "dies" while it waits.
  const modelOf = (name: string): LLM => ({
    invoke: (messages, options) => {
      const tools = messages.filter((message) => message.role === 'tool').length;
      calls.push(`${name}:${tools}`);
      if (name === 'worker-a' && tools === 1) return new Promise(() => {});
      return scripted.invoke(messages, options);
    },
  });

  // Reserve the fake GitHub's port, then start the workers that need its address.
  const placeholder = createFakeGitHub({ webhookUrls: ['http://127.0.0.1:1/webhook'] });
  const githubPort = await listen(placeholder);
  servers.pop();
  await new Promise((done) => placeholder.close(done));
  const githubUrl = `http://127.0.0.1:${githubPort}`;
  const start = async (name: string) => {
    const worker = createWorker({ root, store, model: modelOf(name), github: createGitHubClient(githubUrl), instanceId: name });
    const server = worker.server();
    return { server, url: `http://127.0.0.1:${await listen(server)}` };
  };
  const a = await start('worker-a');
  const b = await start('worker-b');
  await listen(createFakeGitHub({ webhookUrls: [`${a.url}/webhook`, `${b.url}/webhook`], retryMs: 50 }), githubPort);

  const lines: string[] = [];
  await runSimulation({
    githubUrl,
    workers: { 'worker-a': a.url, 'worker-b': b.url },
    log: (line) => lines.push(line),
    stopWorker: async () => {
      dead = true;
      a.server.closeAllConnections();
      await new Promise((done) => a.server.close(done));
    },
  });

  const output = lines.join('\n');
  expect(dead).toBe(true);
  expect(output).toContain('worker-a ran: think, action, delegate, collect, think (still running)');
  expect(output).toContain('worker-a: no answer');
  expect(output).toMatch(/worker-b: 200 asked for permission/);
  // Worker B did not read the file again: it started at the step that was running.
  expect(output).toContain('worker-b ran: think, action\n');
  expect(calls).toEqual(['worker-a:0', 'worker-a:1', 'worker-b:1', 'worker-b:2']);
  expect(output).toContain('Result: 1 pull request, 3 comments on the issue.');
  expect(readFileSync(join(root, 'src/cart.ts'), 'utf8')).toContain('sum += item.price * item.quantity;');
});

// The claims need a store that has them, and real processes to stop. Start the services with
// `docker compose up --build -d`, then run this test with CLUSTER=1. It kills worker-a.
test.skipIf(!process.env.CLUSTER)('with docker: a busy session is refused until the dead worker\'s claim ends', async () => {
  const { execSync } = await import('node:child_process');
  const chapter = new URL('..', import.meta.url);
  const lines: string[] = [];

  await runSimulation({
    githubUrl: 'http://localhost:14110',
    workers: { 'worker-a': 'http://localhost:14121', 'worker-b': 'http://localhost:14122' },
    log: (line) => lines.push(line),
    stopWorker: async (name) => void execSync(`docker compose kill ${name}`, { cwd: chapter, stdio: 'ignore' }),
  });

  const output = lines.join('\n');
  expect(output).toContain('worker-a: no answer');
  expect(output).toContain('worker-b: 409 worker-b: session is busy, try again later');
  expect(output).toMatch(/worker-b: 200 asked for permission/);
  expect(output).toContain('worker-b ran: think, action\n');
  expect(output).toContain('Result: 1 pull request, 3 comments on the issue.');
  saveTranscript('cluster', output);

  // What the store kept: one row for each save, with the worker that made it.
  const rows = execSync(
    `docker compose exec -T postgres psql -U agent -d agent -A -F ' | ' -c "` +
      `select version, run::json->>'phase' as phase, coalesce(run::json->'step'->>'step', run::json->>'step', '-') as next_step, ` +
      `run::json->'metadata'->>'instanceId' as worker from session_runs where agent_id = 'coding-agent' order by version"`,
    { cwd: chapter, encoding: 'utf8' },
  );
  expect(rows).toContain('running | think | worker-a');
  expect(rows).toContain('completed | - | worker-b');
  saveTranscript('runs', rows);
}, 180_000);
