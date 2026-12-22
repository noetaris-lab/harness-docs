// #region setup
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { SessionInFlightError, type SessionStore } from '@noetaris/harness';
import type { LLM, Message } from '@noetaris/harness-types';
import { createSupportAgent } from './agent.ts';

type Agent = ReturnType<typeof createSupportAgent>;
/** What `agent.run` and `agent.resume` resolve with: the end signal and the state. */
type Outcome = Awaited<ReturnType<Agent['run']>>;

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  let text = '';
  for await (const chunk of request) text += chunk;
  return text === '' ? {} : (JSON.parse(text) as Record<string, unknown>);
}

const send = (response: ServerResponse, status: number, body: unknown) =>
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
// #endregion setup

// #region outcome
/** Turns the outcome of a run into an HTTP status and a body. */
async function toResponse(agent: Agent, sessionId: string, outcome: Outcome): Promise<{ status: number; body: unknown }> {
  const error = outcome.state.$error;

  switch (outcome.signal) {
    case 'answered': {
      const last = (outcome.state.messages).at(-1);
      return { status: 200, body: { status: 'answered', answer: last?.role === 'assistant' ? last.content : '' } };
    }
    // The run waits for a person. Tell the client what to answer, and where.
    case '$interrupt': {
      const session = await agent.status(sessionId);
      const pending = session.phase === 'paused' ? session.pendingInterrupts : [];
      return { status: 202, body: { status: 'waiting', questions: pending.map(({ interruptId, prompt }) => ({ interruptId, prompt })) } };
    }
    case '$error':
      // The session has an open question: the client must answer it first.
      if (error?.name === 'SessionPendingInterruptError') return { status: 409, body: { status: 'waiting' } };
      // Another instance works on this session: the client may try again.
      if (error?.name === 'SessionBusyError' || error?.name === 'LeaseExpiredError') return { status: 409, body: { status: 'busy' } };
      // A step failed. The session is saved, and the same request can be sent again.
      return { status: 502, body: { status: 'failed', error: error?.message ?? 'unknown error' } };
    // The run was stopped, for example because the server shuts down. Its signal is null.
    default:
      return { status: 503, body: { status: 'stopped' } };
  }
}
// #endregion outcome

// #region frame-start
export function createHttpServer(model: LLM, store: SessionStore): Server & { stopRuns(): void } {
  const agent = createSupportAgent(model, store);
  /** The runs in progress, so they can be stopped when the server shuts down. */
  const running = new Set<{ stop(): void }>();

  // #region track
  /** Waits for a run, and keeps track of it while it works. */
  async function settle(handle: ReturnType<Agent['run']>): Promise<Outcome> {
    running.add(handle);
    try {
      return await handle;
    } finally {
      running.delete(handle);
    }
  }
  // #endregion track

  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const match = url.pathname.match(/^\/sessions\/([\w-]+)(\/messages|\/answers|\/stream)?$/);
      if (!match) return send(response, 404, { error: 'not found' });
      const [, sessionId, action] = match as [string, string, string | undefined];

      // The four handlers of the next sections go here, one `if` for each request.
      // #endregion frame-start

      // #region messages
      // A new message: one turn on the session.
      if (request.method === 'POST' && action === '/messages') {
        const { text } = await readJson(request);
        if (typeof text !== 'string' || text === '') return send(response, 400, { error: 'text is required' });
        // The client's idempotency key becomes the request id: a repeated request runs once.
        const key = request.headers['idempotency-key'];
        const handle = agent.run(
          { messages: [{ role: 'user', content: text }] },
          { sessionId, ...(typeof key === 'string' && key !== '' ? { requestId: key } : {}) },
        );
        const result = await toResponse(agent, sessionId, await settle(handle));
        return send(response, result.status, result.body);
      }
      // #endregion messages

      // #region answers
      // An answer to an open question: the paused run continues.
      if (request.method === 'POST' && action === '/answers') {
        const { interruptId, answer } = await readJson(request);
        if (typeof interruptId !== 'string') return send(response, 400, { error: 'interruptId is required' });
        const session = await agent.status(sessionId);
        const open = session.phase === 'paused' && session.pendingInterrupts.some((item) => item.interruptId === interruptId);
        if (!open) return send(response, 409, { error: 'no such open question' });
        const result = await toResponse(agent, sessionId, await settle(agent.resume(answer, sessionId, interruptId)));
        return send(response, result.status, result.body);
      }
      // #endregion answers

      // #region status
      // Where the session stands. A client can poll this.
      if (request.method === 'GET' && action === undefined) {
        return send(response, 200, await agent.status(sessionId));
      }
      // #endregion status

      // #region stream
      // A turn with progress: events are sent as server-sent events while the run works.
      if (request.method === 'POST' && action === '/stream') {
        const { text } = await readJson(request);
        const event = (name: string, data: unknown) => response.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
        const key = request.headers['idempotency-key'];

        // Start the run first. If it throws, no header was sent yet, and the client gets a status code.
        const handle = agent.run(
          { messages: [{ role: 'user', content: String(text ?? '') }] },
          {
            sessionId,
            ...(typeof key === 'string' && key !== '' ? { requestId: key } : {}),
            listeners: { progress: (payload: unknown) => event('progress', payload) },
          },
        );
        response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
        // The client went away: there is nobody to answer. Stop the run.
        response.on('close', () => handle.stop());
        const result = await toResponse(agent, sessionId, await settle(handle));
        event('result', result.body);
        return response.end();
      }
      // #endregion stream

      // #region frame-end
      return send(response, 405, { error: 'method not allowed' });
    } catch (error) {
      // This process already runs a turn on the session. `agent.run` and `agent.resume` throw
      // this error at once: they do not resolve with `$error`.
      if (error instanceof SessionInFlightError) return send(response, 409, { status: 'busy' });
      // `readJson` could not parse the body: a mistake of the client, not of the server.
      if (error instanceof SyntaxError) return send(response, 400, { error: 'the body is not valid JSON' });
      return send(response, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });

  // #region shutdown
  /** Stops every run in progress. Each one is saved as paused, and continues with the next request. */
  const stopRuns = () => {
    for (const handle of running) handle.stop();
  };
  // #endregion shutdown

  return Object.assign(server, { stopRuns });
}
// #endregion frame-end

// #region serve
/** Starts the service, and stops it cleanly when the process is asked to end. */
export function serve(model: LLM, store: SessionStore, port: number) {
  const server = createHttpServer(model, store);
  server.listen(port);

  process.once('SIGTERM', () => {
    // Stop the runs first, so that their requests can answer. Then stop taking requests.
    server.stopRuns();
    server.close();
  });
  return server;
}
// #endregion serve
