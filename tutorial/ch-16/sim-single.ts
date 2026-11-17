// A simulation of one issue from start to finish, against the fake GitHub.
// The simulation of chapter 15, kept for the tests of the single worker.
import { pathToFileURL } from 'node:url';
import type { Delivery, Issue, PullRequest } from './fake-github/server.ts';

export interface SimulationOptions {
  /** The fake GitHub, for example http://localhost:14010. */
  githubUrl: string;
  log?: (line: string) => void;
  /** Called after the agent asked its question and before the approval. Tests restart the worker here. */
  beforeApproval?: () => Promise<void>;
}

// #region simulation
export async function runSimulation({ githubUrl, log = console.log, beforeApproval }: SimulationOptions): Promise<void> {
  const api = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const response = await fetch(`${githubUrl}${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}`);
    return (await response.json()) as T;
  };
  /** Waits until the worker has answered a webhook, and returns its last answer. */
  const answerTo = async (deliveryId: string, count = 1): Promise<string> => {
    for (let tries = 0; tries < 600; tries += 1) {
      const delivery = await api<Delivery>('GET', `/deliveries/${deliveryId}`);
      if (delivery.responses.length >= count) {
        const last = delivery.responses.at(-1)!;
        return `${last.status} ${last.body}`;
      }
      await new Promise((done) => setTimeout(done, 100));
    }
    throw new Error(`the worker did not answer ${deliveryId}`);
  };
  const issue = () => api<Issue>('GET', '/repos/acme/shop/issues/1');
  const lastBotComment = async () => (await issue()).comments.filter((comment) => comment.author.endsWith('[bot]')).at(-1);
  const indent = (text: string) => text.split('\n').map((line) => `      ${line}`).join('\n');

  log('1. A user opens an issue.');
  const opened = await api<{ delivery: string }>('POST', '/repos/acme/shop/issues', {
    title: 'The cart total ignores the quantity',
    body: 'Two coffees at $12 and one filter at $4 give $16. Expected: $28. See src/cart.ts.',
  });
  log(`   webhook ${opened.delivery} -> worker: ${await answerTo(opened.delivery)}`);
  const question = await lastBotComment();
  log(`   the agent comments:\n${indent(question!.body)}`);

  log('2. GitHub delivers the same webhook again.');
  await api('POST', `/deliveries/${opened.delivery}/redeliver`);
  log(`   webhook ${opened.delivery} -> worker: ${await answerTo(opened.delivery, 2)}`);
  log(`   comments on the issue: ${(await issue()).comments.length}`);

  await beforeApproval?.();

  const code = question!.body.match(/\/approve ([0-9a-f]{6})/)![1];
  log(`3. The user approves: /approve ${code}`);
  const approved = await api<{ delivery: string }>('POST', '/repos/acme/shop/issues/1/comments', {
    body: `/approve ${code}`,
    author: 'octocat',
  });
  log(`   webhook ${approved.delivery} -> worker: ${await answerTo(approved.delivery)}`);
  log(`   the agent comments:\n${indent((await lastBotComment())!.body)}`);

  log('4. GitHub delivers the approval again.');
  await api('POST', `/deliveries/${approved.delivery}/redeliver`);
  log(`   webhook ${approved.delivery} -> worker: ${await answerTo(approved.delivery, 2)}`);

  const pulls = await api<PullRequest[]>('GET', '/repos/acme/shop/pulls');
  log(`Result: ${pulls.length} pull request, ${(await issue()).comments.length} comments on the issue.`);
  for (const pull of pulls) {
    log(`   #${pull.number} "${pull.title}" changes ${pull.files.map((file) => file.path).join(', ')}`);
    const fixed = pull.files[0]?.content.split('\n').find((line) => line.includes('sum +='));
    log(`   new line in ${pull.files[0]?.path}: ${fixed?.trim()}`);
  }
}
// #endregion simulation

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await runSimulation({ githubUrl: process.env.GITHUB_URL ?? 'http://localhost:14010' });
}
