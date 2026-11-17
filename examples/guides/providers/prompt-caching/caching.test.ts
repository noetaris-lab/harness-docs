import { OpenAI } from '@noetaris/harness-openai';
import { expect, test } from 'vitest';
import { createTenantModels } from './per-tenant.ts';

process.env.OPENAI_API_KEY ??= 'test-key';

test('each tenant gets its own adapter, created once', () => {
  const modelFor = createTenantModels('gpt-test');

  const acme = modelFor('acme');
  expect(acme).toBeInstanceOf(OpenAI);
  expect(modelFor('acme')).toBe(acme);
  expect(modelFor('globex')).not.toBe(acme);
});
