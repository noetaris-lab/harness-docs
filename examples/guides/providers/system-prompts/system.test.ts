import { expect, test } from 'vitest';
import { say, scripted } from '../../../_shared/scripted.ts';
import { askWithBlocks, askWithString, systemFor } from './system.ts';

test('the system prompt is an option of the call, not a message', async () => {
  const model = scripted([say('We open at nine.')]);

  expect(await askWithString(model, 'When do you open?')).toBe('We open at nine.');

  expect(model.lastOptions.system).toBe('You are a support assistant for a bike shop. Answer in one sentence.');
  expect(model.lastMessages).toEqual([{ role: 'user', content: 'When do you open?' }]);
});

test('a system prompt in blocks keeps its fixed part first', async () => {
  const model = scripted([say('ok')]);

  await askWithBlocks(model, { name: 'Ana', language: 'Portuguese' }, [{ role: 'user', content: 'Olá' }]);
  const ana = model.lastOptions.system;
  await askWithBlocks(model, { name: 'Binh', language: 'Vietnamese' }, [{ role: 'user', content: 'Xin chào' }]);
  const binh = model.lastOptions.system;

  expect(ana).toEqual(systemFor({ name: 'Ana', language: 'Portuguese' }));
  expect((ana as unknown[])[0]).toEqual((binh as unknown[])[0]);
  expect((ana as unknown[])[1]).not.toEqual((binh as unknown[])[1]);
});
