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
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

const listen = (server: Server, port = 0): Promise<number> =>
  new Promise((done) => {
    servers.push(server);
    server.listen(port, '127.0.0.1', () => done((server.address() as AddressInfo).port));
  });
const closeServer = (server: Server) =>
  new Promise<void>((done) => {
    server.closeAllConnections();
    server.close(() => done());
  });

/** A fake GitHub and a worker that talk to each other, with a counting model. */
async function setup() {
  const root = copyOfProject();
  const store = new InMemorySessionStore();
  let calls = 0;
  const scripted = createScriptedModel();
  const model: LLM = { invoke: (messages, options) => ((calls += 1), scripted.invoke(messages, options)) };

  // The worker's port must be known before GitHub starts, and GitHub's before the worker starts.
  const placeholder = createFakeGitHub({ webhookUrl: 'http://127.0.0.1:1/webhook' });
  const githubPort = await listen(placeholder);
  await closeServer(placeholder);
  const githubUrl = `http://127.0.0.1:${githubPort}`;
  const startWorker = () => createWorker({ root, store, model, github: createGitHubClient(githubUrl) }).server();
  let worker = startWorker();
  const workerPort = await listen(worker);
  await listen(createFakeGitHub({ webhookUrl: `http://127.0.0.1:${workerPort}/webhook` }), githubPort);

  return {
    root,
    githubUrl,
    modelCalls: () => calls,
    /** Stops the worker and starts a new one: a new agent object, the same store. */
    restartWorker: async () => {
      await closeServer(worker);
      worker = startWorker();
      await listen(worker, workerPort);
    },
  };
}

test('an issue becomes a question, an approval, and a pull request', async () => {
  const { root, githubUrl, modelCalls, restartWorker } = await setup();
  const lines: string[] = [];

  await runSimulation({
    githubUrl,
    log: (line) => lines.push(line),
    beforeApproval: async () => {
      lines.push('   (the worker is restarted here)');
      await restartWorker();
    },
  });

  const output = lines.join('\n');
  // The first delivery asked for permission; the repeat did nothing.
  expect(output).toContain('webhook delivery-1 -> worker: 200 asked for permission (');
  expect(output).toContain('webhook delivery-1 -> worker: 200 duplicate delivery, nothing to do');
  // The approval continued the run in a new worker; its repeat did nothing.
  expect(output).toContain('-> worker: 200 opened pull request #1');
  expect(output).toContain('-> worker: 200 no open question with this code, nothing to do');
  expect(output).toContain('Result: 1 pull request, 3 comments on the issue.');
  expect(readFileSync(join(root, 'src/cart.ts'), 'utf8')).toContain('sum += item.price * item.quantity;');
  // read_file, edit_file, final answer: three model calls, in spite of four deliveries and a restart.
  expect(modelCalls()).toBe(3);
  saveTranscript('sim', output);
});

test('a denial leaves the file as it was and the agent explains', async () => {
  const { root, githubUrl } = await setup();
  const post = (path: string, body: unknown) =>
    fetch(`${githubUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(
      (response) => response.json() as Promise<any>,
    );
  const answered = async (delivery: string) => {
    for (;;) {
      const item = await fetch(`${githubUrl}/deliveries/${delivery}`).then((response) => response.json() as Promise<any>);
      if (item.responses.length > 0) return item.responses[0].body as string;
      await new Promise((done) => setTimeout(done, 20));
    }
  };

  const opened = await post('/repos/acme/shop/issues', { title: 'Cart bug', body: 'See src/cart.ts' });
  const asked = await answered(opened.delivery);
  const code = asked.match(/\(([0-9a-f]{6})\)/)![1];
  const denied = await post('/repos/acme/shop/issues/1/comments', { body: `/deny ${code}`, author: 'octocat' });

  expect(await answered(denied.delivery)).toBe('answered');
  expect(readFileSync(join(root, 'src/cart.ts'), 'utf8')).toContain('sum += item.price;');
  const issue = await fetch(`${githubUrl}/repos/acme/shop/issues/1`).then((response) => response.json() as Promise<any>);
  expect(issue.comments.at(-1).body).toContain('I did not change anything.');
});

test('comments that are not commands, and wrong codes, change nothing', async () => {
  const { githubUrl, modelCalls } = await setup();
  const worker = async (body: string) => {
    const created = await fetch(`${githubUrl}/repos/acme/shop/issues/1/comments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ body, author: 'octocat' }),
    }).then((response) => response.json() as Promise<any>);
    for (;;) {
      const item = await fetch(`${githubUrl}/deliveries/${created.delivery}`).then((response) => response.json() as Promise<any>);
      if (item.responses.length > 0) return item.responses[0].body as string;
      await new Promise((done) => setTimeout(done, 20));
    }
  };
  await fetch(`${githubUrl}/repos/acme/shop/issues`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Cart bug', body: 'See src/cart.ts' }),
  });
  // Wait for the agent's question.
  for (;;) {
    const issue = await fetch(`${githubUrl}/repos/acme/shop/issues/1`).then((response) => response.json() as Promise<any>);
    if (issue.comments.length > 0) break;
    await new Promise((done) => setTimeout(done, 20));
  }
  const before = modelCalls();

  expect(await worker('Thanks, looking forward to the fix!')).toBe('not a command, ignored');
  expect(await worker('/approve 000000')).toBe('no open question with this code, nothing to do');
  expect(modelCalls()).toBe(before);
});
