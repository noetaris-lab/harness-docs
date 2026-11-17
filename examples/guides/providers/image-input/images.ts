import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import type { ImageBlock, LLM, Message } from '@noetaris/harness-types';

// #region block
const MEDIA_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/** Reads an image file into a content block: base64 data and a media type. */
export async function imageBlock(path: string): Promise<ImageBlock> {
  const mediaType = MEDIA_TYPES[extname(path).toLowerCase()];
  if (mediaType === undefined) throw new Error(`not a supported image type: ${path}`);
  // Raw base64. No "data:image/png;base64," in front.
  return { type: 'image', data: (await readFile(path)).toString('base64'), mediaType };
}
// #endregion block

// #region ask
/** Asks a question about one image. */
export async function describeImage(model: LLM, path: string, question: string): Promise<string> {
  const messages: Message[] = [
    {
      role: 'user',
      // Text and images in one message, as a list of blocks.
      content: [{ type: 'text', text: question }, await imageBlock(path)],
    },
  ];
  const response = await model.invoke(messages);
  return response.text;
}
// #endregion ask

// #region pointers
/** What the state keeps for a user message: the text, and the paths of its images. */
export interface StoredUserMessage {
  role: 'user';
  text: string;
  imagePaths: string[];
}

/** Builds the message for the model from the stored one. Call it in the step, for each model call. */
export async function toModelMessage(stored: StoredUserMessage): Promise<Message> {
  return {
    role: 'user',
    content: [{ type: 'text', text: stored.text }, ...(await Promise.all(stored.imagePaths.map(imageBlock)))],
  };
}
// #endregion pointers
