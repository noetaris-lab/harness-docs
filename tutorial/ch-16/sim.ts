// A simulation with two workers: one of them is stopped in the middle of a turn.
//   pnpm sim        (in the chapter folder, while `docker compose up` runs)
import { execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import type { Delivery, Issue, PullRequest } from './fake-github/server.ts';

export interface SimulationOptions {
  /** The fake GitHub, for example http://localhost:14110. */
  githubUrl: string;
  /** The workers by name, with the address where each one answers `/stats`. */
  workers: Record<string, string>;
  /** Stops a worker at once, without letting it finish anything. */
  stopWorker: (name: string) => Promise<void>;
  log?: (line: string) => void;
}

// #region simulation
export async function runSimulation({ githubUrl, workers, stopWorker, log = console.log }: SimulationOptions): Promise<void> {
  const api = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const response = await fetch(`${githubUrl}${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}`);
    return (await response.json()) as T;
  };
  const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const nameOf = (target: string) =>
    Object.keys(workers).find((name) => new URL(workers[name]!).host === target || target.startsWith(`${name}:`)) ?? target;
  /** The main-loop steps a worker ran so far. */
  const stepsOf = async (name: string): Promise<string[]> =>
    ((await (await fetch(`${workers[name]}/stats`)).json()) as { steps: string[] }).steps;

  /**
   * Waits until a worker accepted a delivery. Returns each different answer once, in the
   * order it first came: how often a "busy" answer repeats depends on timing.
   */
  const answersTo = async (deliveryId: string): Promise<string[]> => {
    for (let tries = 0; tries < 900; tries += 1) {
      const delivery = await api<Delivery>('GET', `/deliveries/${deliveryId}`);
      if (delivery.responses.some((response) => response.status >= 200 && response.status < 300)) {
        const lines = delivery.responses.map(
          (response) => `${nameOf(response.target)}: ${response.status === 0 ? '' : `${response.status} `}${response.body}`,
        );
        return [...new Set(lines)];
      }
      await sleep(100);
    }
    throw new Error(`no worker accepted ${deliveryId}`);
  };
  const issue = () => api<Issue>('GET', '/repos/acme/shop/issues/1');
  const lastBotComment = async () => (await issue()).comments.filter((comment) => comment.author.endsWith('[bot]')).at(-1);
  const indent = (text: string) => text.split('\n').map((line) => `      ${line}`).join('\n');
  const [first, second] = Object.keys(workers) as [string, string];

  log('1. A user opens an issue. The webhook goes to ' + first + '.');
  const opened = await api<{ delivery: string }>('POST', '/repos/acme/shop/issues', {
    title: 'The cart total ignores the quantity',
    body: 'Two coffees at $12 and one filter at $4 give $16. Expected: $28. See src/cart.ts.',
  });
  // The turn reads the file, then the model takes its time over the next call.
  let before: string[] = [];
  while (before.filter((step) => step === 'think').length < 2) {
    await sleep(100);
    before = await stepsOf(first);
  }
  log(`   ${first} ran: ${before.join(', ')} (still running)`);

  log(`2. ${first} is stopped in the middle of the turn.`);
  await stopWorker(first);
  log(`   webhook ${opened.delivery} is delivered again until a worker accepts it:`);
  for (const line of await answersTo(opened.delivery)) log(`      ${line}`);
  log(`   ${second} ran: ${(await stepsOf(second)).join(', ')}`);
  const question = await lastBotComment();
  log(`   the agent comments:\n${indent(question!.body)}`);

  const code = question!.body.match(/\/approve ([0-9a-f]{6})/)![1];
  log(`3. The user approves: /approve ${code}`);
  const approved = await api<{ delivery: string }>('POST', '/repos/acme/shop/issues/1/comments', {
    body: `/approve ${code}`,
    author: 'octocat',
  });
  for (const line of await answersTo(approved.delivery)) log(`      ${line}`);
  log(`   the agent comments:\n${indent((await lastBotComment())!.body)}`);

  const pulls = await api<PullRequest[]>('GET', '/repos/acme/shop/pulls');
  log(`Result: ${pulls.length} pull request, ${(await issue()).comments.length} comments on the issue.`);
  const all = [...before, ...(await stepsOf(second))];
  log(`   The step action ran ${all.filter((step) => step === 'action').length} times in total:`);
  log('   once to read the file, once to ask, once to edit after the approval.');
}
// #endregion simulation

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await runSimulation({
    githubUrl: process.env.GITHUB_URL ?? 'http://localhost:14110',
    workers: { 'worker-a': 'http://localhost:14121', 'worker-b': 'http://localhost:14122' },
    // Kills the container: the process gets no chance to save or to release anything.
    stopWorker: async (name) => void execSync(`docker compose kill ${name}`, { stdio: 'ignore' }),
  });
}
