import { createAgent, type Observer, type SessionStore } from '@noetaris/harness';
import type { LLM, Tool, ToolCall, ToolCallEvent } from '@noetaris/harness-types';
import type { harness as codingHarness, PermissionRequest } from './agent.ts';
import type { ChatMessage, ImageStore } from './images.ts';
import { mergeTools } from './mcp.ts';
import { createTools, type Toolbox } from './tools.ts';

/** The part of a step's ctx that a call to a helper agent needs. */
export interface CallerContext {
  /** The model of the calling run. A helper uses it when it has no model of its own. */
  model: LLM;
  sessionId: string;
  runId: string;
  signal: AbortSignal;
  interrupt(prompt: unknown, id?: string): Promise<unknown>;
  emit(name: string, payload?: unknown): void;
}

/** The helper agents an agent can call. The model sees them as tools. */
export interface Specialists {
  definitions: Tool[];
  has(name: string): boolean;
  /** Runs the helper for one tool call and returns its report. */
  call(call: ToolCall, ctx: CallerContext): Promise<string>;
}

/** For agents that have no helpers: the helpers themselves. */
export const noSpecialists: Specialists = {
  definitions: [],
  has: () => false,
  call: async (call) => {
    throw new Error(`unknown specialist: ${call.name}`);
  },
};

// #region prompts
const EXPLORER_PROMPT = `You are the explorer, a helper of a coding agent. You only read code.
You get one question about the project. Use the tools to list, search and read files until you can answer it.
Answer with a short report: the answer, then the files and line numbers that prove it.
Never guess what a file contains: read it.`;

const REVIEWER_PROMPT = `You are the reviewer, a helper of a coding agent. You do not change code.
You get a description of a change. Read the changed files, and the diff if a git tool is available.
Answer with a short verdict: "OK" or "Problem", then one line for each problem with the file and line.`;
// #endregion prompts

// #region definitions
const definitions: Tool[] = [
  {
    name: 'ask_explorer',
    description:
      'Ask the explorer, a helper agent that searches and reads the project. Use it for a question that needs many files. It returns a short report.',
    inputSchema: {
      type: 'object',
      properties: { task: { type: 'string', description: 'The question, with everything the explorer must know.' } },
      required: ['task'],
    },
  },
  {
    name: 'ask_reviewer',
    description:
      'Ask the reviewer, a helper agent, to check a change you made. It returns "OK" or a list of problems.',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'Which files changed, and what the change should do.' },
      },
      required: ['task'],
    },
  },
];
// #endregion definitions

interface Options {
  harness: typeof codingHarness;
  root: string;
  store: SessionStore;
  /** The model of the helpers. Default: the model of the calling run. */
  model?: LLM;
  images: ImageStore;
  extraTools: Toolbox[];
  observer?: Observer;
}

// #region create
export function createSpecialists({ harness, root, store, model: helperModel, images, extraTools, observer }: Options): Specialists {
  const withStore = harness.store({ session: store });
  const readOnly = createTools(root, { readOnly: true });
  const options = observer ? { observer } : {};

  // Same harness, same loop. Only the prompt, the tools and the model differ.
  const agents = {
    ask_explorer: createAgent('explorer', withStore, {
      prompt: EXPLORER_PROMPT,
      tools: readOnly,
      images,
      specialists: noSpecialists,
    }, options),
    ask_reviewer: createAgent('reviewer', withStore, {
      prompt: REVIEWER_PROMPT,
      tools: mergeTools(readOnly, ...extraTools),
      images,
      specialists: noSpecialists,
    }, options),
  };
  const idOf = { ask_explorer: 'explorer', ask_reviewer: 'reviewer' } as const;
  type Name = keyof typeof agents;
  // #endregion create

  // #region call
  async function call(toolCall: ToolCall, ctx: CallerContext): Promise<string> {
    // The helpers' own model, or the model of the run that calls them.
    const model = helperModel ?? ctx.model;
    const name = toolCall.name as Name;
    const agent = agents[name];
    const who = idOf[name];
    const task = String((toolCall.input as { task?: unknown })?.task ?? '');
    // One session for each call, with a stable id: a replay of the step finds the same session.
    const sessionId = `${ctx.sessionId}:${toolCall.id}`;
    // What every run of the helper gets, the first one and each resumed one. None of it is
    // saved with the helper's session, so each call passes it again.
    const resources = {
      model,
      parentRunId: ctx.runId,
      signal: ctx.signal,
      // Pass the helper's tool calls on as an event of this run.
      listeners: {
        'tool.call': (payload: unknown) =>
          ctx.emit('specialist.tool', { agent: who, ...(payload as ToolCallEvent) }),
      },
    };

    // Whether this attempt of the step did any work for the helper.
    let worked = false;

    for (;;) {
      const status = await agent.status(sessionId);

      // The helper finished, in this attempt or in an earlier one. Do not run it again.
      if (status.phase === 'completed') {
        const saved = await store.load(who, sessionId);
        if (worked) ctx.emit('specialist.done', { agent: who, task });
        return report(who, saved?.finalState ?? {}, status.signal);
      }

      // The helper waits for an answer. Ask through this run: the first time this pauses it,
      // and after a resume it returns the answer.
      if (status.phase === 'paused' && status.pendingInterrupts.length > 0) {
        const pending = status.pendingInterrupts[0]!;
        const request: PermissionRequest = { ...(pending.prompt as PermissionRequest), agent: who };
        const answer = await ctx.interrupt(request, `${sessionId}:${pending.interruptId}`);
        await agent.resume(answer, sessionId, pending.interruptId, resources);
        worked = true;
        continue;
      }

      // Start the helper, or continue a helper that was stopped.
      if (status.phase === 'fresh') ctx.emit('specialist.start', { agent: who, task });
      worked = true;
      const outcome = await agent.run(
        status.phase === 'fresh' ? { messages: [{ role: 'user', content: task }] } : {},
        { sessionId, ...resources },
      );
      if (outcome.signal === '$error') {
        const error = outcome.state.$error;
        return `Error: the ${who} failed: ${error?.message}`;
      }
      if (outcome.signal === null) return `Error: the ${who} was stopped.`;
    }
  }
  // #endregion call

  return { definitions, has: (name) => name in agents, call };
}

// #region report
/** The last answer of a helper, as the text of a tool result. */
function report(who: string, state: Record<string, unknown>, signal: string | undefined): string {
  if (signal === 'too_many_rounds') return `Error: the ${who} used too many tool rounds and gave no answer.`;
  if (signal === 'failed') return `Error: the ${who} failed: ${String(state.failure)}`;
  const messages = (state.messages ?? []) as ChatMessage[];
  const last = messages.at(-1);
  return last?.role === 'assistant' && last.content ? last.content : `Error: the ${who} gave no answer.`;
}
// #endregion report
