import { randomUUID } from 'node:crypto';
import { composeObservers, type Observer } from '@noetaris/harness';
import type { LLM, ToolCallEvent } from '@noetaris/harness-types';
import { AGENT_ID, createCodingAgent, type PermissionRequest } from './agent.ts';
import { createImageStore, splitAttachments, type ChatMessage } from './images.ts';
import { createRunRecorder, createSessionStore } from './sessions.ts';
import type { Toolbox } from './tools.ts';
import { createUsageMeter, describeUsage } from './usage.ts';

/** How the chat talks to the person: the terminal in `main.ts`, a script in tests. */
export interface ChatIO {
  /** Returns the next line the person typed, or `null` when the input ended. */
  ask(): Promise<string | null>;
  /** Asks a yes/no question. Returns `null` when the input ended before an answer. */
  confirm(question: string): Promise<boolean | null>;
  /** Prints an answer. */
  print(text: string): void;
  /** Prints one short progress line. */
  note(text: string): void;
  /**
   * Registers what Ctrl+C does. The handler returns `true` when it stopped a turn,
   * `false` when no turn was running.
   */
  onCancel(handler: () => boolean): void;
}

// #region describe
/** A tool input on one line. Long values, such as file content, are cut. */
function describe(input: unknown): string {
  return JSON.stringify(input, (_key, value) =>
    typeof value === 'string' && value.length > 60 ? `${value.slice(0, 57)}...` : value,
  );
}
// #endregion describe

// #region chat
// #region setup
export async function chat(
  io: ChatIO,
  model: LLM,
  root: string = process.cwd(),
  startSessionId: string = randomUUID(),
  extraTools: Toolbox[] = [],
  helperModel: LLM = model,
  observer?: Observer,
): Promise<void> {
  const store = createSessionStore(root);
  // #region meter
  // Count the tokens of every model call, of the coding agent and of its helpers.
  const meter = createUsageMeter();
  // Record every step of every run, so a session can be played back later.
  const recorder = createRunRecorder(root);
  const observers = composeObservers([meter.observer, recorder, ...(observer ? [observer] : [])]);
  const agent = createCodingAgent(root, store, model, extraTools, helperModel, observers);
  // #endregion meter
  const images = createImageStore(root);
  let sessionId = startSessionId;
  // #endregion setup

  // #region cancel
  type RunHandle = ReturnType<typeof agent.run>;
  /** The run that is working right now, if any. */
  let current: RunHandle | null = null;
  io.onCancel(() => {
    if (current === null) return false;
    // Stops the run at the next step boundary and aborts ctx.signal,
    // which cuts the model call in flight.
    current.stop();
    return true;
  });
  // #endregion cancel

  // #region finish-turn
  /**
   * Waits for a run. Each time it pauses on a permission request, asks the person and
   * resumes it. Returns `false` when the input ended while a question was open.
   */
  async function finishTurn(first: RunHandle): Promise<boolean> {
    let handle = first;
    for (;;) {
      current = handle;
      const outcome = await handle;
      current = null;

      if (outcome.signal !== '$interrupt') {
        report(outcome);
        // #region print-usage
        const usage = meter.take();
        if (usage.calls > 0) io.note(`[tokens] ${describeUsage(usage)}`);
        // #endregion print-usage
        return true;
      }
      // #region pending
      // A pause inside a fork can have several open questions, one for each paused branch.
      // The status lists them all. Answer the first; the run pauses again for the next.
      const status = await agent.status(sessionId);
      const pending = status.phase === 'paused' ? status.pendingInterrupts[0] : undefined;
      if (pending === undefined) return true;
      const answer = await askPermission(pending.prompt as PermissionRequest);
      // #endregion pending
      if (answer === null) return false;
      handle = handle.resume(answer, pending.interruptId);
    }
  }

  // #region ask-permission
  function askPermission(request: PermissionRequest): Promise<boolean | null> {
    const who = request.agent === undefined ? '' : `the ${request.agent} to use `;
    return io.confirm(`Allow ${who}${request.tool} ${describe(request.input)}?`);
  }
  // #endregion ask-permission
  // #endregion finish-turn

  // #region report
  function report(outcome: Awaited<RunHandle>): void {
    const error = outcome.state.$error as Error | null;
    // A stop between two steps gives signal null. A stop that cut the model call gives "stopped".
    if (outcome.signal === null || outcome.signal === 'stopped') {
      io.note('[stopped] Your next message continues this turn.');
      return;
    }
    if (outcome.signal === '$error') {
      io.print(`error: ${error?.message}`);
      return;
    }
    // #region failed
    if (outcome.signal === 'failed') {
      io.print(`The turn failed: ${outcome.state.failure}\nYour message is saved. Send another message to try again.`);
      return;
    }
    // #endregion failed
    if (outcome.signal === 'too_many_rounds') {
      io.print('Stopped: the agent used too many tool rounds. Ask again to let it continue.');
      return;
    }
    const messages = outcome.state.messages as ChatMessage[];
    const last = messages.at(-1);
    io.print(last?.role === 'assistant' ? (last.content ?? '') : '');
    const changedFiles = outcome.state.changedFiles as string[];
    if (changedFiles.length > 0) io.note(`[changed] ${changedFiles.join(', ')}`);
  }
  // #endregion report

  // #region flush
  // #region flush-start
  try {
  // #endregion flush-start
    // #region status
    const status = await agent.status(sessionId);
    io.note(
      status.phase === 'fresh'
        ? `[session] new session ${sessionId}`
        : `[session] continuing session ${sessionId} (${status.phase})`,
    );
    // The program was closed while a permission question was open. Ask it again.
    if (status.phase === 'paused' && status.pendingInterrupts.length > 0) {
      const pending = status.pendingInterrupts[0]!;
      const answer = await askPermission(pending.prompt as PermissionRequest);
      if (answer === null) return;
      if (!(await finishTurn(agent.resume(answer, sessionId, pending.interruptId)))) return;
    }
    // #endregion status

    for (;;) {
      const line = await io.ask();
      if (line === null || line.trim() === '/exit') break;
      if (line.trim() === '') continue;

      // #region rewind
      if (line.trim() === '/rewind') {
        // One record per saved run, oldest first. A turn with questions has several records,
        // so go back to the last finished point before the newest record: a run that completed,
        // or the first record of a session that a rewind made (paused, and it has no step).
        const history = await store.loadHistory(AGENT_ID, sessionId);
        const before = history
          .slice(0, -1)
          .findLast((record) => record.phase === 'completed' || (record.phase === 'paused' && record.step === undefined));
        if (before === undefined) {
          io.note('[session] nothing to rewind to');
          continue;
        }
        // A new session that starts from the state that run left.
        sessionId = await store.branch(AGENT_ID, sessionId, before.runId);
        io.note(`[session] rewound, now in session ${sessionId}`);
        continue;
      }
      // #endregion rewind

      // #region attach
      // Copy attached images into the image folder. The message keeps only pointers to them.
      const { text, paths } = splitAttachments(line);
      const message: ChatMessage = { role: 'user', content: text };
      try {
        if (paths.length > 0) message.images = paths.map((path) => images.save(path));
      } catch (error) {
        io.note(`[image] ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      for (const path of paths) io.note(`[image] attached ${path}`);
      // #endregion attach

      // #region turn
      const run = agent.run(
        // Only what is new. The store has the rest of the conversation.
        { messages: [message], changedFiles: [], rounds: 0, failure: null },
        {
          sessionId,
          // Called each time a step emits the event "tool.call".
          listeners: {
            'tool.call': (payload: unknown) => {
              const call = payload as ToolCallEvent;
              io.note(`[tool] ${call.toolName} ${describe(call.input)}`);
            },
            // A tool call of a helper agent, passed on by the step `delegate`.
            'specialist.tool': (payload: unknown) => {
              const call = payload as ToolCallEvent & { agent: string };
              io.note(`[${call.agent}] ${call.toolName} ${describe(call.input)}`);
            },
            // #region progress
            'specialist.start': (payload: unknown) => {
              const { agent, task } = payload as { agent: string; task: string };
              io.note(`[${agent}] started: ${task}`);
            },
            'specialist.done': (payload: unknown) => {
              const { agent, task } = payload as { agent: string; task: string };
              io.note(`[${agent}] done: ${task}`);
            },
            // #endregion progress
          },
        },
      );
      if (!(await finishTurn(run))) break;
      // #endregion turn
    }
  // #region flush-end
  } finally {
    // The recorder writes in the background. Wait for it before the program ends.
    await recorder.flush();
  }
  // #endregion flush-end
  // #endregion flush
}
// #endregion chat
