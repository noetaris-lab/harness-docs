// #region string
import type { LLM, Message, TextBlock } from '@noetaris/harness-types';

/** The simple form: the system prompt is a string. */
export async function askWithString(model: LLM, question: string): Promise<string> {
  const response = await model.invoke([{ role: 'user', content: question }], {
    system: 'You are a support assistant for a bike shop. Answer in one sentence.',
  });
  return response.text;
}
// #endregion string

// #region blocks
const RULES = 'You are a support assistant for a bike shop. Answer in one sentence.';

/** The system prompt in parts: the fixed rules first, then what changes with the customer. */
export function systemFor(customer: { name: string; language: string }): TextBlock[] {
  return [
    // The same for everyone: mark the end of it for the prompt cache.
    { type: 'text', text: RULES, cachePoint: true },
    { type: 'text', text: `The customer is ${customer.name}. Answer in ${customer.language}.` },
  ];
}

export async function askWithBlocks(model: LLM, customer: { name: string; language: string }, messages: Message[]) {
  return model.invoke(messages, { system: systemFor(customer) });
}
// #endregion blocks
