import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import type { ImageBlock, Message } from '@noetaris/harness-types';

// #region types
/** A pointer to an image file. This is what the state keeps, not the image itself. */
export interface ImageRef {
  /** File name inside the image folder. */
  file: string;
  mediaType: string;
}

/** A message as the state keeps it: a user message can point to images. */
export type ChatMessage =
  | Exclude<Message, { role: 'user' }>
  | { role: 'user'; content: string; images?: ImageRef[] };
// #endregion types

const MEDIA_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/** Keeps the images of one project and builds the blocks a model call needs. */
export interface ImageStore {
  /** Copies an image file into the image folder and returns a pointer to the copy. */
  save(path: string): ImageRef;
  /** Turns stored messages into the messages for a model call, with the image bytes. */
  toModelMessages(messages: ChatMessage[]): Promise<Message[]>;
}

// #region store
export function createImageStore(root: string): ImageStore {
  const dir = join(root, '.coding-agent', 'images');
  mkdirSync(dir, { recursive: true });

  return {
    save(path) {
      const mediaType = MEDIA_TYPES[extname(path).toLowerCase()];
      if (mediaType === undefined) throw new Error(`not a supported image type: ${path}`);
      const bytes = readFileSync(resolve(root, path));
      // The name comes from the content, so the same picture is stored once.
      const file = `${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}${extname(path).toLowerCase()}`;
      if (!existsSync(join(dir, file))) writeFileSync(join(dir, file), bytes);
      return { file, mediaType };
    },

    // #region to-model
    async toModelMessages(messages) {
      return Promise.all(
        messages.map(async (message): Promise<Message> => {
          if (message.role !== 'user' || message.images === undefined) return message;
          const blocks: ImageBlock[] = await Promise.all(
            message.images.map(async (ref) => ({
              type: 'image' as const,
              data: (await readFile(join(dir, ref.file))).toString('base64'),
              mediaType: ref.mediaType,
            })),
          );
          return { role: 'user', content: [{ type: 'text', text: message.content }, ...blocks] };
        }),
      );
    },
    // #endregion to-model
  };
}
// #endregion store

// #region attachments
/**
 * Finds `@path` words that name an image file, for example `@shots/bug.png`.
 * Returns the line without them, and the paths.
 */
export function splitAttachments(line: string): { text: string; paths: string[] } {
  const paths: string[] = [];
  const text = line
    .replace(/(^|\s)@(\S+\.(?:png|jpe?g|webp))(?=\s|$)/gi, (_match, space: string, path: string) => {
      paths.push(path);
      return space;
    })
    .replace(/\s+/g, ' ')
    .trim();
  return { text, paths };
}
// #endregion attachments
