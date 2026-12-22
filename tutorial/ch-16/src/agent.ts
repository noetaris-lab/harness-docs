import { createAgent, createHarness, field, required, runtime } from '@noetaris/harness';
import { runTool, type LLM } from '@noetaris/harness-types';
import type { AgentOptions, SessionStore } from '@noetaris/harness';
import { createImageStore, type ChatMessage, type ImageStore } from './images.ts';
import { mergeTools } from './mcp.ts';
import { createSpecialists, type CallerContext, type Specialists } from './specialists.ts';
import { createTools, type Toolbox } from './tools.ts';

// #region prompt
const SYSTEM_PROMPT = `You are a coding agent that works in a terminal, inside the user's project.
Use the tools to list, read and search the project files before you answer.
Never guess what a file contains: read it.
To change code, read the file, then use edit_file for a small change or write_file for a new file.
When the user attaches a screenshot, look at it before you read code.
For a question that needs many files, ask the explorer with ask_explorer and work from its report.
You can ask several helpers in one message, each with its own question. They then work at the same time.
After you changed code, ask the reviewer with ask_reviewer before you tell the user it is done.
Tools whose name has two underscores, like git__status, come from connected servers.
The user is asked before each change and before each call of a connected tool. If the user does not allow it, do not try the same call again: ask what to do.
After a change, say in one or two sentences what you changed.
Be short and exact. When you show code, show only the lines that matter.`;
// #endregion prompt

// #region ctx
/** What the steps need. All but the model is fixed when an agent is created. */
interface Ctx {
  /** The caller supplies the model for each run. */
  model: LLM;
  /** The system prompt. Each agent built on this harness has its own. */
  prompt: string;
  /** The helper agents this agent can call. */
  specialists: Specialists;
  /** The tools of one project folder. */
  tools: Toolbox;
  /** The images of one project folder. */
  images: ImageStore;
}

/** What `action` asks the person before it changes a file. */
export interface PermissionRequest {
  tool: string;
  input: unknown;
  /** The helper agent that asks, when the question comes from one. */
  agent?: string;
}
// #endregion ctx

/** How often a step that waits for the model extends the claim on its session. */
export const KEEP_ALIVE_MS = 3_000;

// #region limit
/** How many times one turn may call the model before the agent must stop. */
export const MAX_ROUNDS = 20;
// #endregion limit

// #region state
// #region schema-export
/** The state fields. Playback needs them to merge recorded updates the way the loop did. */
export const schema = {
  // The conversation so far. An update is appended to it.
  messages: field<ChatMessage[]>({
    default: () => [],
    reduce: (all, more) => [...all, ...more],
  }),
  // The files changed in this turn. No reducer: each turn starts it again with [].
  changedFiles: field<string[]>({ default: () => [] }),
  // How many times this turn called the model. No reducer: each turn starts it again with 0.
  rounds: field<number>({ default: () => 0 }),
  // #region failure
  // Why this turn failed, or null. No reducer: each turn starts it again with null.
  failure: field<string | null>({ default: () => null }),
  // #endregion failure
  // #region slots
  // The reports of the helper agents. Each branch of the fork writes its own field.
  reports1: field<ChatMessage[]>({ default: () => [] }),
  reports2: field<ChatMessage[]>({ default: () => [] }),
  reports3: field<ChatMessage[]>({ default: () => [] }),
  // #endregion slots
};

export const harness = createHarness<Ctx>()(schema)
  // #endregion schema-export
  // #endregion state
  .provide('model', runtime())
  .provide('tools', required())
  .provide('images', required())
  .provide('prompt', required())
  .provide('specialists', required())
  .loop((l) =>
    l
      .start()
      // #region think
      .step('think', {
        run: async (state, ctx) => {
          // #region think-call
          // The state has pointers to images. Read the bytes now, only for this call.
          const messages = await ctx.images.toModelMessages(state.messages);
          // #endregion think-call
          // #region think-stop
          // #region keep-alive
          // A model call can take longer than the claim on the session lives. Extend the
          // claim every few seconds while this step works.
          const stopKeepAlive = ctx.keepAlive({ every: KEEP_ALIVE_MS });
          // #endregion keep-alive
          let response;
          try {
            response = await ctx.model.invoke(messages, {
              // #region cache-point
              // The prompt and the tool list are the same in every call. The mark on the last
              // block lets the provider cache everything up to here.
              system: [{ type: 'text', text: ctx.prompt, cachePoint: true }],
              // #endregion cache-point
              tools: [...ctx.tools.definitions, ...ctx.specialists.definitions],
              signal: ctx.signal,
            });
          } catch (error) {
            // The run was stopped (Ctrl+C) while the model worked. That is not a failure:
            // end the step with no update. The route then ends the turn with "stopped".
            if (ctx.signal.aborted) return {};
            throw error;
          } finally {
            stopKeepAlive();
          }
          // #endregion think-stop
          // Keep the tool calls in the conversation: the model must see them next to the results.
          const message: ChatMessage = { role: 'assistant', content: response.text };
          if (response.toolCalls.length > 0) message.toolCalls = response.toolCalls;
          return { messages: [message], rounds: state.rounds + 1 };
        },
        // #region route
        route: (state) => {
          const last = state.messages.at(-1);
          // The model call was cut by a stop, so `run` added no answer.
          if (last?.role !== 'assistant') return 'stopped';
          const wantsTools = last.toolCalls !== undefined;
          if (!wantsTools) return 'answer';
          return state.rounds >= MAX_ROUNDS ? 'too_many_rounds' : 'use_tools';
        },
        // #endregion route
      })
      .on('use_tools')
      .to('action')
      .on('answer')
      .end()
      .on('too_many_rounds')
      .to('close_calls')
      .on('stopped')
      .end()
      // #endregion think
      // #region action
      .step('action', {
        run: async (state, ctx) => {
          const last = state.messages.at(-1);
          // #region action-calls
          // Calls to helper agents are left for the step `delegate`.
          const calls = (last?.role === 'assistant' ? (last.toolCalls ?? []) : []).filter(
            (call) => !ctx.specialists.has(call.name),
          );
          // #endregion action-calls

          // #region ask
          // Ask first, before any tool runs. When the run is resumed, this step runs again
          // from its first line, and each interrupt that was answered returns its answer.
          const allowed = new Map<string, boolean>();
          for (const call of calls) {
            if (!ctx.tools.needsPermission(call.name)) continue;
            const request: PermissionRequest = { tool: call.name, input: call.input };
            allowed.set(call.id, (await ctx.interrupt(request, call.id)) === true);
          }
          // #endregion ask

          // #region run-tools
          const results: ChatMessage[] = [];
          const changed: string[] = [];
          for (const call of calls) {
            if (allowed.get(call.id) === false) {
              results.push({ role: 'tool', toolCallId: call.id, content: 'The user did not allow this tool call.' });
              continue;
            }
            let content: string;
            try {
              content = await runTool(ctx, call, () => ctx.tools.run(call.name, call.input), {
                captureIO: true,
              });
              if (ctx.tools.changesFile(call.name)) changed.push((call.input as { path: string }).path);
            } catch (error) {
              // A failed tool is not a failed run. Tell the model, so it can try something else.
              content = `Error: ${error instanceof Error ? error.message : String(error)}`;
            }
            results.push({ role: 'tool', toolCallId: call.id, content });
          }
          // #endregion run-tools
          // #region action-return
          return {
            messages: results,
            changedFiles: [...new Set([...state.changedFiles, ...changed])],
          };
          // #endregion action-return
        },
      })
      // #endregion action
      // #region delegate
      // Three branches run at the same time. Each one takes its share of the helper calls.
      .fork('delegate')
      .branch('helper1', (b) =>
        b
          .start()
          .step('ask1', {
            run: async (state, ctx) => ({ reports1: await askHelpers(0, state.messages, ctx) }),
            route: () => 'done',
          })
          .on('done')
          .end(),
      )
      .branch('helper2', (b) =>
        b
          .start()
          .step('ask2', {
            run: async (state, ctx) => ({ reports2: await askHelpers(1, state.messages, ctx) }),
            route: () => 'done',
          })
          .on('done')
          .end(),
      )
      .branch('helper3', (b) =>
        b
          .start()
          .step('ask3', {
            run: async (state, ctx) => ({ reports3: await askHelpers(2, state.messages, ctx) }),
            route: () => 'done',
          })
          .on('done')
          .end(),
      )
      // #endregion delegate
      // #region collect
      // The join runs when every branch has ended. It sees what each branch wrote.
      .join('collect', {
        run: (state) => ({
          messages: [...state.reports1, ...state.reports2, ...state.reports3],
          reports1: [],
          reports2: [],
          reports3: [],
        }),
      })
      .next('think')
      // #endregion collect
      // #region close-calls
      // The limit ended the turn before `action` could run the last tool calls.
      // Each of them still gets a `tool` message.
      .step('close_calls', {
        run: (state) => ({
          messages: answerOpenCalls(state.messages, 'Not run: this turn reached its limit of rounds.'),
        }),
        route: () => 'too_many_rounds',
      })
      .on('too_many_rounds')
      .end()
      // #endregion close-calls
      // #region give-up
      // Any step that throws ends up here. `state.$error` is what it threw.
      .step('give_up', {
        run: (state) => {
          return {
            failure: state.$error?.message ?? 'unknown error',
            // The step may have failed after the model asked for tools. Answer those calls too.
            messages: answerOpenCalls(state.messages, 'Not run: the turn failed.'),
          };
        },
        route: () => 'failed',
      })
      .on('failed')
      .end()
      .onError('give_up'),
      // #endregion give-up
  );

// #region open-calls
/**
 * Makes one `tool` message for each tool call that has no result yet.
 * A conversation must not keep a tool call without its `tool` message.
 */
function answerOpenCalls(messages: ChatMessage[], content: string): ChatMessage[] {
  const asked = messages.findLastIndex((message) => message.role === 'assistant');
  const last = messages[asked];
  const calls = last?.role === 'assistant' ? (last.toolCalls ?? []) : [];
  const answered = new Set(
    messages.slice(asked + 1).map((message) => (message.role === 'tool' ? message.toolCallId : undefined)),
  );
  return calls
    .filter((call) => !answered.has(call.id))
    .map((call) => ({ role: 'tool', toolCallId: call.id, content }));
}
// #endregion open-calls

// #region ask-helpers
const BRANCHES = 3;

/**
 * Runs the helper calls of one branch: call number 0, 3, 6, … for branch 0, and so on.
 * A branch with no call returns an empty list.
 */
async function askHelpers(
  branch: number,
  messages: ChatMessage[],
  ctx: CallerContext & { specialists: Specialists },
): Promise<ChatMessage[]> {
  const asked = messages.findLast((message) => message.role === 'assistant');
  const calls = (asked?.role === 'assistant' ? (asked.toolCalls ?? []) : [])
    .filter((call) => ctx.specialists.has(call.name))
    .filter((_call, index) => index % BRANCHES === branch);

  const reports: ChatMessage[] = [];
  for (const call of calls) {
    // May pause this branch. It is safe to run again: a helper that finished is not run twice.
    const content = await ctx.specialists.call(call, ctx);
    reports.push({ role: 'tool', toolCallId: call.id, content });
  }
  return reports;
}
// #endregion ask-helpers

// #region agent
export const AGENT_ID = 'coding-agent';

/**
 * Creates the agent for one project folder. Its sessions are saved in `store`.
 * `extraTools` are added to the built-in file tools. The helper agents use `helperModel`, or the model of the run that calls them.
 * `options` are the agent options of the coding agent and of its helpers.
 */
export function createCodingAgent(
  root: string,
  store: SessionStore,
  extraTools: Toolbox[] = [],
  helperModel?: LLM,
  options: AgentOptions = {},
) {
  const images = createImageStore(root);
  return createAgent(
    AGENT_ID,
    harness.store({ session: store }),
    {
      prompt: SYSTEM_PROMPT,
      tools: mergeTools(createTools(root), ...extraTools),
      images,
      specialists: createSpecialists({ harness, root, store, model: helperModel, images, extraTools, options }),
    },
    // For example an observer, an instance id, or `checkpoint: 'step'`.
    options,
  );
}
// #endregion agent
