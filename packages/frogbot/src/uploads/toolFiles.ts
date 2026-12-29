import type { ModelMessage, ToolContent, ToolResultPart, UserContent } from 'ai';

import type { FrogBotRequest } from '../types/request.js';
import { unavailableMarker } from './attachmentParts.js';
import { parsePointer } from './pointer.js';
import { readRunFile } from './readPointer.js';

type ContentItem = Extract<ToolResultPart['output'], { type: 'content' }>['value'][number];

type LoadedItem = Extract<ContentItem, { type: 'file-data' | 'text' }>;

const MAX_TOOL_FILE_BYTES = 20 * 1024 * 1024;

/** Per run: each pointer is read once, however many steps send it. */
export type ToolFileCache = Map<string, Promise<LoadedItem>>;

/** The part a tool's `modelOutput` file becomes: the pointer only, until `loadToolFiles` reads it. */
export function toolFilePart(pointer: string): ContentItem {
  return { type: 'custom', providerOptions: { frogbot: { file: pointer } } };
}

function filePointer(item: ContentItem): string | undefined {
  if (item.type !== 'custom') return undefined;

  const file = item.providerOptions?.frogbot?.file;

  return typeof file === 'string' ? file : undefined;
}

async function loadFile({
  req,
  pointer,
  overrideAccess,
  chatId,
}: {
  req: FrogBotRequest;
  pointer: string;
  overrideAccess: boolean;
  chatId: string | number | undefined;
}): Promise<LoadedItem> {
  try {
    const file = await readRunFile({
      req,
      pointer: parsePointer(pointer),
      overrideAccess,
      chatId,
      maxBytes: MAX_TOOL_FILE_BYTES,
    });

    return {
      type: 'file-data',
      data: file.data.toString('base64'),
      mediaType: file.mimeType,
      filename: file.filename,
    };
  } catch (error) {
    req.frogbot.logger.debug({ err: error, pointer }, '[frogbot] A tool result file did not load');

    return { type: 'text', text: unavailableMarker({ filename: pointer }) };
  }
}

/**
 * Reads the files a tool's `modelOutput` named, with the run's access (a trusted run reads `asset:`
 * pointers only from its own chat, as `readPieceFile` does), and puts each in the tool
 * result as a file part, or as a line naming it when it no longer loads. Messages without such a
 * file come back unchanged.
 */
export async function loadToolFiles({
  req,
  messages,
  overrideAccess = false,
  chatId,
  cache = new Map(),
}: {
  req: FrogBotRequest;
  messages: ModelMessage[];
  overrideAccess?: boolean;
  /** The chat the run is in, if any. */
  chatId?: string | number;
  cache?: ToolFileCache;
}): Promise<ModelMessage[]> {
  const load = (pointer: string) => {
    if (!cache.has(pointer)) cache.set(pointer, loadFile({ req, pointer, overrideAccess, chatId }));

    return cache.get(pointer)!;
  };

  const results = messages.map(async (message): Promise<ModelMessage> => {
    if (message.role !== 'tool' || !message.content.some(hasToolFile)) return message;

    const content = await Promise.all(
      message.content.map(async (part) => {
        if (!hasToolFile(part)) return part;

        const output = part.output as Extract<ToolResultPart['output'], { type: 'content' }>;
        const value = await Promise.all(
          output.value.map(async (item): Promise<ContentItem> => {
            const pointer = filePointer(item);

            return pointer === undefined ? item : load(pointer);
          }),
        );

        return { ...part, output: { ...output, value } };
      }),
    );

    return { ...message, content };
  });

  return Promise.all(results);
}

function hasToolFile(part: ToolContent[number]): part is ToolResultPart {
  return (
    part.type === 'tool-result' &&
    part.output.type === 'content' &&
    part.output.value.some((item) => filePointer(item) !== undefined)
  );
}

/**
 * Moves the files out of the tool results into a user message after the step's tool messages, as
 * OpenCode v1 does, when the model's API can't carry them in a tool result. The results keep their
 * text, and every tool call is still answered before the user message.
 */
export function toolFilesToUser({
  messages,
  provider,
}: {
  messages: ModelMessage[];
  provider: string;
}): ModelMessage[] {
  if (!messages.some(hasFileInToolResult) || !stringifiesToolFiles(provider)) return messages;

  const files: Exclude<UserContent, string> = [];
  const result: ModelMessage[] = [];

  const flush = () => {
    if (files.length === 0) return;

    result.push({
      role: 'user',
      content: [
        { type: 'text', text: 'The files from the tool results above:' },
        ...files.splice(0),
      ],
    });
  };

  for (const message of messages) {
    if (message.role !== 'tool') flush();

    result.push(hasFileInToolResult(message) ? withoutFiles(message, files) : message);
  }

  flush();

  return result;
}

function withoutFiles(
  message: Extract<ModelMessage, { role: 'tool' }>,
  files: Exclude<UserContent, string>,
): ModelMessage {
  const content = message.content.map((part) => {
    if (part.type !== 'tool-result' || part.output.type !== 'content') return part;

    const kept = part.output.value.filter((item) => {
      if (item.type !== 'file-data') return true;

      files.push({
        type: 'file',
        data: item.data,
        mediaType: item.mediaType,
        ...(item.filename ? { filename: item.filename } : {}),
      });

      return false;
    });

    return { ...part, output: { ...part.output, value: kept } };
  });

  return { ...message, content };
}

function stringifiesToolFiles(provider: string): boolean {
  return provider.endsWith('.chat') && !provider.startsWith('google.');
}

function hasFileInToolResult(
  message: ModelMessage,
): message is Extract<ModelMessage, { role: 'tool' }> {
  return (
    message.role === 'tool' &&
    message.content.some(
      (part) =>
        part.type === 'tool-result' &&
        part.output.type === 'content' &&
        part.output.value.some((item) => item.type === 'file-data'),
    )
  );
}
