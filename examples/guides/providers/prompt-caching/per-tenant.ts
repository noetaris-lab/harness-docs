// #region per-tenant
import { OpenAI } from '@noetaris/harness-openai';
import type { LLM } from '@noetaris/harness-types';

/**
 * One adapter for each tenant, each with its own cache key. `promptCacheKey` is an option of
 * the adapter, not of a call, so a key per tenant means an instance per tenant.
 */
export function createTenantModels(model: string) {
  const models = new Map<string, LLM>();
  return (tenantId: string): LLM => {
    let instance = models.get(tenantId);
    if (instance === undefined) {
      instance = new OpenAI(model, { promptCacheKey: `support-agent:${tenantId}` });
      models.set(tenantId, instance);
    }
    return instance;
  };
}
// #endregion per-tenant
