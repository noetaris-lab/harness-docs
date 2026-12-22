// #region blocks
import { toBlocks, type LLM, type Message, type Tool } from '@noetaris/harness-types';

/** A user message is a string, or a list of blocks. `toBlocks` gives you blocks either way. */
export function describeContent(): void {
  const plain: Message = { role: 'user', content: 'What is in this picture?' };
  const withImage: Message = {
    role: 'user',
    content: [
      { type: 'text', text: 'What is in this picture?' },
      { type: 'image', data: 'iVBORw0KGgo=', mediaType: 'image/png' },
    ],
  };
  for (const message of [plain, withImage]) {
    if (message.role !== 'user') continue;
    console.log(toBlocks(message.content).map((block) => block.type).join(' + '));
  }
}
// #endregion blocks

// #region tool
// A tool is described to the model with a name, a description and a JSON Schema.
const getWeather: Tool = {
  name: 'get_weather',
  description: 'Get the weather of a city right now.',
  inputSchema: {
    type: 'object',
    properties: { city: { type: 'string' } },
    required: ['city'],
  },
};

// The function behind the tool. The model never sees it: your code calls it.
const weatherIn = (city: string): string => `Rain, 24°C in ${city}`;
// #endregion tool

// #region round
/** One question, one tool round, one answer. Only the contract is used: no harness. */
export async function askWeather(model: LLM): Promise<void> {
  const system = 'You are a weather assistant. Use the tool, then answer in one sentence.';
  const messages: Message[] = [{ role: 'user', content: 'Do I need an umbrella in Hanoi?' }];

  // Call 1. The model may answer, or ask for tools.
  const first = await model.invoke(messages, { system, tools: [getWeather] });
  console.log(`call 1: stopReason=${first.stopReason} toolCalls=${JSON.stringify(first.toolCalls)}`);

  // Keep the request in the conversation, as an assistant message with its tool calls.
  messages.push({ role: 'assistant', content: first.text, toolCalls: first.toolCalls });
  // Run each tool yourself, and answer each call with a tool message that has the call's id.
  for (const call of first.toolCalls) {
    const { city } = call.input as { city: string };
    messages.push({ role: 'tool', toolCallId: call.id, content: weatherIn(city) });
  }

  // Call 2. The model sees the call next to its result.
  const second = await model.invoke(messages, { system, tools: [getWeather] });
  console.log(`call 2: stopReason=${second.stopReason} text=${JSON.stringify(second.text)}`);
  console.log(`usage of call 2: ${JSON.stringify(second.usage)}`);
  console.log(`roles sent in call 2: ${messages.map((message) => message.role).join(', ')}`);
}
// #endregion round
