import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import type { SessionStore } from '@noetaris/harness';
import type { LLM } from '@noetaris/harness-types';
import { createCodingAgent, type PermissionRequest } from './agent.ts';
import { BOT, type GitHubClient } from './github.ts';
import type { ChatMessage } from './images.ts';

export interface WorkerOptions {
  /** The checked-out repository the agent works in. */
  root: string;
  store: SessionStore;
  model: LLM;
  github: GitHubClient;
  /** The name of this worker process. It is saved with every run this worker makes. */
  instanceId?: string;
}

/** What the worker answers to one webhook. */
export interface WebhookResult {
  status: number;
  body: string;
}

/** A short code for an open question, so an answer can say which question it is for. */
function codeOf(interruptId: string): string {
  return createHash('sha256').update(interruptId).digest('hex').slice(0, 6);
}

export function createWorker({ root, store, model, github, instanceId = 'worker' }: WorkerOptions) {
  // #region agent-options
  /** The steps this worker ran, for the simulation to show who did what. */
  const steps: string[] = [];
  const agent = createCodingAgent(root, store, model, [], model, {
    // Who runs a session. Saved with each run, and shown by agent.status().
    instanceId,
    // Save the session after every finished step, not only at the end of a run.
    checkpoint: 'step',
    observer: {
      // Only the steps of the main loop, not the ones inside the fork's branches.
      onStepStart: (ctx) => {
        if (!ctx.branchPath?.length) steps.push(ctx.stepName);
      },
    },
  });
  // #endregion agent-options
  type Outcome = Awaited<ReturnType<typeof agent.run>>;

  // #region publish
  /** Tells GitHub how a run ended: a question, an answer with a pull request, or a failure. */
  async function publish(issue: number, sessionId: string, outcome: Outcome): Promise<string> {
    if (outcome.signal === '$interrupt') {
      const status = await agent.status(sessionId);
      const pending = status.phase === 'paused' ? status.pendingInterrupts[0] : undefined;
      if (pending === undefined) return 'paused';
      const request = pending.prompt as PermissionRequest;
      const code = codeOf(pending.interruptId);
      await github.comment(
        issue,
        `I want to use \`${request.tool}\` with \`${JSON.stringify(request.input)}\`.\n` +
          `Reply \`/approve ${code}\` to allow it, or \`/deny ${code}\`.`,
      );
      return `asked for permission (${code})`;
    }

    if (outcome.signal === 'answer') {
      const messages = outcome.state.messages as ChatMessage[];
      const last = messages.at(-1);
      const answer = last?.role === 'assistant' ? (last.content ?? '') : '';
      const changed = outcome.state.changedFiles as string[];
      if (changed.length === 0) {
        await github.comment(issue, answer);
        return 'answered';
      }
      // A real worker would push a branch. The simulation sends the new file contents.
      const pull = await github.openPullRequest({
        title: `Fix #${issue}`,
        body: answer,
        files: changed.map((path) => ({ path, content: readFileSync(join(root, path), 'utf8') })),
      });
      await github.comment(issue, `${answer}\n\nOpened pull request #${pull}.`);
      return `opened pull request #${pull}`;
    }

    const reason = outcome.signal === 'failed' ? String(outcome.state.failure) : `the run ended with ${outcome.signal}`;
    await github.comment(issue, `I could not finish: ${reason}`);
    return 'reported a failure';
  }
  // #endregion publish

  // #region busy
  /**
   * Another worker holds the session, or took it over from this one. Answer "try again later":
   * the sender delivers again, and the request id makes that safe.
   */
  function busyAnswer(outcome: Outcome): WebhookResult | undefined {
    const error = outcome.signal === '$error' ? (outcome.state.$error as Error | null) : null;
    if (error?.name === 'SessionBusyError') return { status: 409, body: `${instanceId}: session is busy, try again later` };
    if (error?.name === 'LeaseExpiredError') return { status: 409, body: `${instanceId}: lost the session to another worker` };
    return undefined;
  }
  // #endregion busy

  // #region issue-opened
  /** A new issue starts a session. The issue number is the session, the delivery is the request. */
  async function onIssueOpened(deliveryId: string, issue: { number: number; title: string; body: string }): Promise<WebhookResult> {
    const sessionId = `issue-${issue.number}`;
    let ran = false;
    const outcome = await agent.run(
      {
        messages: [{ role: 'user', content: `${issue.title}\n\n${issue.body}` }],
        changedFiles: [],
        rounds: 0,
        failure: null,
      },
      {
        sessionId,
        // The same delivery id never runs twice: a repeat returns the outcome of the first time.
        requestId: deliveryId,
        // A run that really runs starts with this hook. A repeat fires no hook at all.
        observer: { onRunStart: () => void (ran = true) },
      },
    );
    const busy = busyAnswer(outcome);
    if (busy) return busy;
    if (!ran) return { status: 200, body: 'duplicate delivery, nothing to do' };
    return { status: 200, body: await publish(issue.number, sessionId, outcome) };
  }
  // #endregion issue-opened

  // #region comment
  /** A comment `/approve <code>` or `/deny <code>` answers the open question with that code. */
  async function onComment(issueNumber: number, comment: { author: string; body: string }): Promise<WebhookResult> {
    if (comment.author === BOT) return { status: 200, body: 'own comment, ignored' };
    const command = comment.body.trim().match(/^\/(approve|deny)\s+([0-9a-f]{6})\b/);
    if (!command) return { status: 200, body: 'not a command, ignored' };

    const sessionId = `issue-${issueNumber}`;
    const status = await agent.status(sessionId);
    const pending =
      status.phase === 'paused'
        ? status.pendingInterrupts.find((item) => codeOf(item.interruptId) === command[2])
        : undefined;
    // Also the answer to a repeated delivery: the question it answers is no longer open.
    if (pending === undefined) return { status: 200, body: 'no open question with this code, nothing to do' };

    // The run may have been started by another process, long ago. The store has all of it.
    const outcome = await agent.resume(command[1] === 'approve', sessionId, pending.interruptId);
    return busyAnswer(outcome) ?? { status: 200, body: await publish(issueNumber, sessionId, outcome) };
  }
  // #endregion comment

  // #region handle
  async function handle(event: string, deliveryId: string, payload: any): Promise<WebhookResult> {
    if (event === 'issues' && payload.action === 'opened') return onIssueOpened(deliveryId, payload.issue);
    if (event === 'issue_comment' && payload.action === 'created') {
      return onComment(payload.issue.number, payload.comment);
    }
    return { status: 200, body: 'event ignored' };
  }
  // #endregion handle

  // #region server
  function server(): Server {
    return createServer(async (request, response) => {
      // What this worker did so far. The simulation reads it.
      if (request.method === 'GET' && request.url === '/stats') {
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ instanceId, steps }));
        return;
      }
      if (request.method !== 'POST' || request.url !== '/webhook') {
        response.writeHead(404).end();
        return;
      }
      let text = '';
      for await (const chunk of request) text += chunk;
      let result: WebhookResult;
      try {
        result = await handle(
          String(request.headers['x-github-event']),
          String(request.headers['x-github-delivery']),
          JSON.parse(text),
        );
      } catch (error) {
        // This worker already runs the session (the same delivery arrived twice at once).
        const inFlight = error instanceof Error && error.name === 'SessionInFlightError';
        // An error answer makes the sender deliver again later.
        result = { status: inFlight ? 409 : 500, body: error instanceof Error ? error.message : String(error) };
      }
      response.writeHead(result.status, { 'content-type': 'text/plain' }).end(result.body);
    });
  }
  // #endregion server

  return { handle, server, steps };
}
