// Helpers for tests: build the responses a mock model will give, in order.
import type { LLMResponse, ToolCall } from '@noetaris/harness-types';
import { MockOllama, type MockOllamaOptions } from '@noetaris/harness-ollama';

type Usage = LLMResponse['usage'];

const DEFAULT_USAGE: Usage = { inputTokens: 10, outputTokens: 5 };

/** A final text answer. */
export function say(text: string, usage: Usage = DEFAULT_USAGE): LLMResponse {
  return { text, toolCalls: [], stopReason: 'end', usage };
}

/** One tool call. Ids are stable (`call-1`, `call-2`, …) when given through `callTools`. */
export function call(name: string, input: unknown, id = 'call-1'): ToolCall {
  return { id, name, input };
}

/** A response that asks for one or more tool calls. */
export function callTools(
  calls: Array<{ name: string; input: unknown; id?: string }>,
  text = '',
  usage: Usage = DEFAULT_USAGE,
): LLMResponse {
  return {
    text,
    toolCalls: calls.map((c, i) => call(c.name, c.input, c.id ?? `call-${i + 1}`)),
    stopReason: 'tool_use',
    usage,
  };
}

/**
 * A mock model that answers with `responses`, one per `invoke()` call. The
 * last response repeats when the script runs out.
 */
export function scripted(responses: LLMResponse[], options?: MockOllamaOptions): MockOllama {
  return new MockOllama(responses, options);
}
