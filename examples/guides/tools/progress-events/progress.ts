// #region imports
import { createAgent, createHarness, field } from '@noetaris/harness';
import type { LLM, ToolCallEvent, ToolResultEvent } from '@noetaris/harness-types';
import { createToolAgent, weatherTools } from '../tool-loop/tool-loop.ts';
// #endregion imports

// #region tool-progress
/** Runs one question and prints what the agent is doing while it works. */
export async function askWithProgress(model: LLM, question: string, print: (line: string) => void): Promise<string> {
  const agent = createToolAgent(model, weatherTools);

  const outcome = await agent.run(
    { messages: [{ role: 'user', content: question }] },
    {
      // One function for each event name. The payload is what the step passed to ctx.emit.
      listeners: {
        'tool.call': (payload: unknown) => {
          const call = payload as ToolCallEvent;
          print(`  running ${call.toolName}…`);
        },
        'tool.result': (payload: unknown) => {
          const result = payload as ToolResultEvent;
          print(`  ${result.toolName} ${result.error === undefined ? 'done' : 'failed'}`);
        },
      },
      // Points of the run itself, fixed by the harness.
      events: {
        onBeforeStep: (name: string) => {
          if (name === 'think') print('thinking…');
        },
      },
    },
  );

  const last = (outcome.state.messages as Array<{ role: string; content?: string }>).at(-1);
  return last?.content ?? '';
}
// #endregion tool-progress

// #region own-events
/** A step with long work of its own tells the outside how far it is. */
const indexer = createHarness()({
  indexed: field<number>({ default: () => 0 }),
}).loop((l) =>
  l
    .start()
    .step('index', {
      run: async (_state, ctx) => {
        const files = ['cart.ts', 'discount.ts', 'README.md'];
        for (const [i, file] of files.entries()) {
          await new Promise((done) => setTimeout(done, 5)); // the real work
          // An event name of your own, and any payload.
          ctx.emit('index.progress', { file, done: i + 1, total: files.length });
        }
        return { indexed: files.length };
      },
      route: () => 'done',
    })
    .on('done')
    .end(),
);

export async function indexWithProgress(print: (line: string) => void): Promise<void> {
  await createAgent('indexer', indexer, {}).run(
    {},
    {
      listeners: {
        'index.progress': (payload: unknown) => {
          const { file, done, total } = payload as { file: string; done: number; total: number };
          print(`indexed ${done}/${total}: ${file}`);
        },
      },
    },
  );
}
// #endregion own-events
