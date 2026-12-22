import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, vi } from 'vitest';
import { say, scripted } from '../../../_shared/scripted.ts';
import { agent } from './chat-agent.ts';
import config from './model.config.ts';

const model = scripted([say('Hello.')]);
vi.mock('../../../_shared/pick-model.ts', () => ({ pickModel: async () => model }));

const here = dirname(fileURLToPath(import.meta.url));
const input = { messages: [{ role: 'user' as const, content: 'Say hello.' }] };

test('the resources of the config give a debug run its model', async () => {
  const resources = await config.resources!();

  const dbg = config.agent!.debug(input, resources);
  await dbg.current;
  const stop = await dbg.continue();

  expect(stop.kind === 'end' && stop.outcome.signal).toBe('done');
  expect(model.lastMessages).toEqual(input.messages);
});

test('without resources, a debug run of this agent has no model and is refused', () => {
  expect(() => agent.debug(input, {} as never)).toThrow('runtime slot "model" was not provided');
});

test('inspect lists the keys of the resources', () => {
  const text = execFileSync(join(here, '../../../node_modules/.bin/harness'), ['inspect', './model.config.ts'], {
    cwd: here,
    // The adapter is only created here. Nothing is sent to it.
    env: { ...process.env, HARNESS_PROVIDER: 'ollama', HARNESS_MODEL: 'qwen3:4b' },
    encoding: 'utf8',
  });

  expect(text).toContain('resources: model');
  expect(text).toContain('debug: ready');
}, 30_000);
