// #region setup
import { createAgent, createHarness, field, required, type SessionStore } from '@noetaris/harness';
import { runTool, type LLM, type Message, type Tool, type ToolCall } from '@noetaris/harness-types';
import type { Shop } from './shop.ts';

interface Ctx {
  model: LLM;
  shop: Shop;
}

export const SYSTEM = [
  'You are the support assistant of a small shop.',
  'Look an order up before you say anything about it.',
  'You may ask for a refund with the refund_order tool. A member of staff decides.',
  'Answer in one or two short sentences.',
].join(' ');
// #endregion setup

// #region tools
const tools: Tool[] = [
  {
    name: 'find_order',
    description: 'Look up an order by its id.',
    inputSchema: { type: 'object', properties: { orderId: { type: 'string' } }, required: ['orderId'] },
  },
  {
    name: 'refund_order',
    description: 'Refund an order. A member of staff must approve it first.',
    inputSchema: {
      type: 'object',
      properties: { orderId: { type: 'string' }, reason: { type: 'string' } },
      required: ['orderId', 'reason'],
    },
  },
];

/** The tools that change something outside. Each call of these needs a person's yes. */
const NEEDS_APPROVAL = new Set(['refund_order']);
// #endregion tools

// #region think
/** What the staff sees for one request. */
export interface ApprovalRequest {
  kind: 'refund';
  orderId: string;
  reason: string;
}

export const MAX_ROUNDS = 6;

/**
 * `keepAliveMs` is how often `think` renews the claim on the ticket while the model works.
 * Choose about a third of the claim TTL: 10 seconds for the default of 30.
 */
export function createSupportAgent(model: LLM, shop: Shop, store: SessionStore, instanceId: string, keepAliveMs = 10_000) {
  const harness = createHarness<Ctx>()({
    messages: field<Message[]>({ default: () => [], reduce: (all, more) => [...all, ...more] }),
    rounds: field<number>({ default: () => 0 }),
  })
    .provide('model', required())
    .provide('shop', required())
    .store({ session: store })
    .loop((l) =>
      l
        .start()
        .step('think', {
          run: async (state, ctx) => {
            // A model call can be longer than the claim on the ticket. Renew the claim while it runs.
            const stopKeepAlive = ctx.keepAlive({ every: keepAliveMs });
            try {
              const response = await ctx.model.invoke(state.messages, { system: SYSTEM, tools, signal: ctx.signal });
              const message: Message = { role: 'assistant', content: response.text };
              if (response.toolCalls.length > 0) message.toolCalls = response.toolCalls;
              return { messages: [message], rounds: state.rounds + 1 };
            } finally {
              stopKeepAlive();
            }
          },
          route: (state) => {
            const last = state.messages.at(-1);
            const wantsTools = last?.role === 'assistant' && last.toolCalls !== undefined;
            if (!wantsTools) return 'answer';
            return state.rounds >= MAX_ROUNDS ? 'give_up' : 'use_tools';
          },
        })
        .on('use_tools')
        .to('act')
        .on('answer')
        .end()
        .on('give_up')
        .to('give_up')
        // #endregion think
        // #region act
        .step('act', {
          run: async (state, ctx) => {
            const last = state.messages.at(-1);
            const calls = last?.role === 'assistant' ? (last.toolCalls ?? []) : [];

            // 1. Ask first. Every question comes before any tool runs, so that the step can be
            //    run again after each answer without doing anything twice.
            const approved = new Map<string, boolean>();
            for (const call of calls) {
              if (!NEEDS_APPROVAL.has(call.name)) continue;
              const { orderId, reason } = call.input as { orderId: string; reason: string };
              const request: ApprovalRequest = { kind: 'refund', orderId, reason };
              // The id of the tool call is the id of the question: one question for each call.
              approved.set(call.id, (await ctx.interrupt(request, call.id)) === true);
            }

            // 2. Then act.
            const results: Message[] = [];
            for (const call of calls) {
              results.push({ role: 'tool', toolCallId: call.id, content: await runCall(ctx, call, approved.get(call.id)) });
            }
            return { messages: results };
          },
        })
        // #endregion act
        // #region give-up
        .next('think')
        // The budget is used up. Answer the open calls, so that the conversation stays valid.
        .step('give_up', {
          run: (state) => {
            const last = state.messages.at(-1);
            const calls = last?.role === 'assistant' ? (last.toolCalls ?? []) : [];
            return {
              messages: calls.map((call): Message => ({ role: 'tool', toolCallId: call.id, content: 'Not run: too many rounds.' })),
            };
          },
          route: () => 'give_up',
        })
        .on('give_up')
        .end(),
    );
  // #endregion give-up

  // #region run-call
  async function runCall(ctx: Parameters<typeof runTool>[0] & { shop: Shop }, call: ToolCall, approved: boolean | undefined): Promise<string> {
    try {
      return await runTool(ctx, call, async () => {
        const { orderId } = call.input as { orderId: string };
        switch (call.name) {
          case 'find_order': {
            const order = await ctx.shop.findOrder(orderId);
            return order ? JSON.stringify(order) : `There is no order ${orderId}.`;
          }
          case 'refund_order':
            if (approved !== true) return 'A member of staff did not approve this refund.';
            // The id of the tool call is the key: if this step runs twice, the money moves once.
            await ctx.shop.refund(orderId, call.id);
            return `Order ${orderId} was refunded.`;
          default:
            throw new Error(`unknown tool: ${call.name}`);
        }
      });
    } catch (error) {
      return `Error: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  // #endregion run-call

  // #region agent
  return createAgent('support', harness, { model, shop }, { instanceId, checkpoint: 'step' });
  // #endregion agent
}
