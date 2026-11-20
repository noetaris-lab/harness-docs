// #region translate
import { randomUUID } from 'node:crypto';
import type { ObserverAware, TelemetryContext } from '@noetaris/harness';
import {
  toBlocks,
  type InvokeOptions,
  type LLM,
  type LLMErrorEvent,
  type LLMRequestEvent,
  type LLMResponse,
  type LLMUsageEvent,
  type Message,
} from '@noetaris/harness-types';

export interface AcmeOptions {
  /** Where the Acme chat API is. */
  baseUrl: string;
  apiKey?: string;
}

/** What the made-up Acme API answers. */
interface AcmeReply {
  reply: string;
  calls?: Array<{ call_id: string; tool: string; args: unknown }>;
  finish: 'stop' | 'tools' | 'length' | 'blocked';
  tokens: { prompt: number; completion: number };
}

/** The harness messages in the shape the Acme API wants. */
function toAcmeMessages(messages: Message[], system: InvokeOptions['system']) {
  const out: unknown[] = [];
  if (system !== undefined) {
    // `system` is a string or a list of text blocks. Acme takes one string.
    const text = typeof system === 'string' ? system : system.map((block) => block.text).join('\n\n');
    out.push({ role: 'system', text });
  }
  for (const message of messages) {
    if (message.role === 'user') {
      const blocks = toBlocks(message.content);
      // Refuse what the provider cannot take, before any request is sent.
      if (blocks.some((block) => block.type === 'image')) throw new Error('Acme does not accept images.');
      out.push({ role: 'user', text: blocks.map((block) => (block.type === 'text' ? block.text : '')).join('\n\n') });
    } else if (message.role === 'assistant') {
      out.push({
        role: 'assistant',
        text: message.content ?? '',
        calls: (message.toolCalls ?? []).map((call) => ({ call_id: call.id, tool: call.name, args: call.input })),
      });
    } else {
      out.push({ role: 'tool', call_id: message.toolCallId, text: message.content });
    }
  }
  return out;
}

/** The Acme answer in the shape every step expects. */
function toResponse(data: AcmeReply): LLMResponse {
  return {
    text: data.reply,
    toolCalls: (data.calls ?? []).map((call) => ({ id: call.call_id, name: call.tool, input: call.args })),
    stopReason:
      data.finish === 'tools' ? 'tool_use' : data.finish === 'length' ? 'max_tokens' : data.finish === 'blocked' ? 'refusal' : 'end',
    // The provider's own value, for logs.
    providerStopReason: data.finish,
    // Always set `usage`. Leave a cache count out when the provider does not report it.
    usage: { inputTokens: data.tokens.prompt, outputTokens: data.tokens.completion },
  };
}
// #endregion translate

// #region adapter
export class AcmeChat implements LLM, ObserverAware {
  constructor(
    private readonly model: string,
    private readonly options: AcmeOptions,
  ) {}

  /**
   * The harness calls this once for each step, and gives the step the returned view as its
   * model. The view carries the telemetry of that step into each call.
   */
  withTelemetry(telemetry: TelemetryContext): LLM {
    return { invoke: (messages, options) => this.invoke(messages, { ...options, telemetry }) };
  }

  async invoke(messages: Message[], options?: InvokeOptions & { telemetry?: TelemetryContext }): Promise<LLMResponse> {
    const signal = options?.signal;
    // 1. An aborted signal: reject at once, with the signal's reason, and report nothing.
    signal?.throwIfAborted();

    // 2. Translate first. A request that cannot be sent throws here, before any event.
    const body = {
      model: this.model,
      messages: toAcmeMessages(messages, options?.system),
      tools: options?.tools?.map((tool) => ({ name: tool.name, about: tool.description, schema: tool.inputSchema })),
    };

    // 3. "llm.request", just before the call. Every request is followed by exactly one
    //    "llm.response" or "llm.error" with the same callId.
    const telemetry = options?.telemetry;
    const callId = randomUUID();
    const base = { callId, modelId: this.model, providerName: 'acme' };
    const requestEvent: LLMRequestEvent = base;
    telemetry?.observer.onEvent?.(telemetry.stepContext, 'llm.request', requestEvent);

    let response: LLMResponse;
    try {
      const call = async (): Promise<AcmeReply> => {
        const reply = await fetch(`${this.options.baseUrl}/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${this.options.apiKey ?? ''}` },
          body: JSON.stringify(body),
          // 4. Hand the signal to the HTTP call, so an abort closes the request.
          ...(signal ? { signal } : {}),
        });
        if (!reply.ok) throw Object.assign(new Error(`Acme API error: HTTP ${reply.status}`), { status: reply.status });
        return (await reply.json()) as AcmeReply;
      };
      // 5. Run the call inside the observer's scope for it, so a tracing tool can nest under it.
      response = toResponse(telemetry ? await telemetry.within('llm.request', { callId }, call) : await call());
    } catch (caught) {
      // 6. After an abort, the error is the signal's reason, whatever the HTTP stack threw.
      const error = signal?.aborted ? signal.reason : caught;
      const errorEvent: LLMErrorEvent = { ...base, error };
      telemetry?.observer.onEvent?.(telemetry.stepContext, 'llm.error', errorEvent);
      throw error;
    }

    // 7. "llm.response", with the same numbers as `usage`.
    const usageEvent: LLMUsageEvent = {
      ...base,
      stopReason: response.stopReason,
      tokens: { input: response.usage.inputTokens, output: response.usage.outputTokens },
    };
    telemetry?.observer.onEvent?.(telemetry.stepContext, 'llm.response', usageEvent);
    return response;
  }
}
// #endregion adapter
