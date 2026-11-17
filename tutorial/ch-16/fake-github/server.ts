// A very small stand-in for GitHub: issues, comments, pull requests and webhooks, kept in
// memory. It has only what the worker and the simulation need.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

export interface Comment {
  id: number;
  author: string;
  body: string;
}
export interface Issue {
  number: number;
  title: string;
  body: string;
  comments: Comment[];
}
export interface PullRequest {
  number: number;
  title: string;
  body: string;
  files: Array<{ path: string; content: string }>;
}
/** One webhook that was sent, and what the receiver answered each time. */
export interface Delivery {
  id: string;
  event: string;
  payload: unknown;
  responses: Array<{ target: string; status: number; body: string }>;
}

export const BOT = 'coding-agent[bot]';

export interface FakeGitHubOptions {
  /** Where webhooks go. With several addresses, deliveries take turns. */
  webhookUrls: string[];
  /** How long to wait before a delivery that got no good answer is tried again. Default 2000 ms. */
  retryMs?: number;
  /** How often one delivery is tried by itself. Default 10. */
  maxTries?: number;
}

export function createFakeGitHub(options: FakeGitHubOptions): Server {
  const issues: Issue[] = [];
  const pulls: PullRequest[] = [];
  const deliveries: Delivery[] = [];
  let nextComment = 1;

  // #region deliver
  let nextTarget = 0;

  /** Sends a webhook once, to the next worker in turn: the event name and a delivery id in the headers. */
  async function send(delivery: Delivery): Promise<number> {
    const url = options.webhookUrls[nextTarget++ % options.webhookUrls.length]!;
    const target = new URL(url).host;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-github-event': delivery.event,
          'x-github-delivery': delivery.id,
        },
        body: JSON.stringify(delivery.payload),
      });
      delivery.responses.push({ target, status: response.status, body: await response.text() });
      return response.status;
    } catch {
      // The worker is down, or it died before it answered.
      delivery.responses.push({ target, status: 0, body: 'no answer' });
      return 0;
    }
  }

  /**
   * Delivers until a worker answers with success, like a queue that redelivers.
   * The delivery id stays the same on every try.
   */
  async function sendUntilAccepted(delivery: Delivery): Promise<void> {
    for (let tries = 1; tries <= (options.maxTries ?? 10); tries += 1) {
      const status = await send(delivery);
      if (status >= 200 && status < 300) return;
      await new Promise((done) => setTimeout(done, options.retryMs ?? 2_000));
    }
  }

  function deliver(event: string, payload: unknown): Delivery {
    const delivery: Delivery = { id: `delivery-${deliveries.length + 1}`, event, payload, responses: [] };
    deliveries.push(delivery);
    void sendUntilAccepted(delivery);
    return delivery;
  }
  // #endregion deliver

  async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
    let text = '';
    for await (const chunk of request) text += chunk;
    return text === '' ? {} : (JSON.parse(text) as Record<string, unknown>);
  }

  function reply(response: ServerResponse, status: number, body: unknown): void {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  }

  return createServer(async (request, response) => {
    try {
      const path = new URL(request.url ?? '/', 'http://localhost').pathname;
      const route = `${request.method} ${path}`;
      const issueOf = (number: string) => issues.find((issue) => issue.number === Number(number));
      let match: RegExpMatchArray | null;

      if (route === 'POST /repos/acme/shop/issues') {
        const { title, body } = await readJson(request);
        const issue: Issue = { number: issues.length + 1, title: String(title), body: String(body ?? ''), comments: [] };
        issues.push(issue);
        const delivery = deliver('issues', { action: 'opened', issue: { number: issue.number, title: issue.title, body: issue.body } });
        return reply(response, 201, { issue, delivery: delivery.id });
      }
      if ((match = route.match(/^GET \/repos\/acme\/shop\/issues\/(\d+)$/))) {
        const issue = issueOf(match[1]!);
        return issue ? reply(response, 200, issue) : reply(response, 404, { message: 'no such issue' });
      }
      if ((match = route.match(/^POST \/repos\/acme\/shop\/issues\/(\d+)\/comments$/))) {
        const issue = issueOf(match[1]!);
        if (!issue) return reply(response, 404, { message: 'no such issue' });
        const { body, author } = await readJson(request);
        const comment: Comment = { id: nextComment++, author: String(author ?? 'octocat'), body: String(body) };
        issue.comments.push(comment);
        const delivery = deliver('issue_comment', { action: 'created', issue: { number: issue.number }, comment });
        return reply(response, 201, { comment, delivery: delivery.id });
      }
      if (route === 'POST /repos/acme/shop/pulls') {
        const { title, body, files } = await readJson(request);
        const pull: PullRequest = {
          number: pulls.length + 1,
          title: String(title),
          body: String(body ?? ''),
          files: (files ?? []) as PullRequest['files'],
        };
        pulls.push(pull);
        return reply(response, 201, pull);
      }
      if (route === 'GET /repos/acme/shop/pulls') return reply(response, 200, pulls);
      if ((match = route.match(/^GET \/deliveries\/([\w-]+)$/))) {
        const delivery = deliveries.find((item) => item.id === match![1]);
        return delivery ? reply(response, 200, delivery) : reply(response, 404, { message: 'no such delivery' });
      }
      // Sends a webhook again, with the same delivery id. GitHub does this after a timeout,
      // and you can ask for it in the repository settings.
      if ((match = route.match(/^POST \/deliveries\/([\w-]+)\/redeliver$/))) {
        const delivery = deliveries.find((item) => item.id === match![1]);
        if (!delivery) return reply(response, 404, { message: 'no such delivery' });
        await send(delivery);
        return reply(response, 200, delivery);
      }
      return reply(response, 404, { message: `no route: ${route}` });
    } catch (error) {
      return reply(response, 500, { message: String(error) });
    }
  });
}
