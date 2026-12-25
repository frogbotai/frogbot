import { AsyncLocalStorage } from 'node:async_hooks';

import { z } from 'zod';

import { saveChatAsset, type SaveChatAssetProps } from '../chat/saveAsset.js';
import type { DocID } from '../collections/config/types.js';
import type { ToolCtx } from '../tools/types.js';
import type { TypeWithID } from '../types/generated.js';
import type { FrogBotRequest } from '../types/request.js';
import {
  type FilePointer,
  formatPointer,
  looksLikePointer,
  parsePointer,
} from '../uploads/pointer.js';
import { fileReadError, findRunFile, readRunFileBytes } from '../uploads/readPointer.js';

/**
 * A document in the files collection. Its shape is the same whatever collections the app declares.
 * A file saved as a chat asset (in a chat with no files collection) has its pointer, `asset:<id>`, as `id`.
 */
export type PieceFile = TypeWithID & Record<string, unknown>;

/** A piece's file input: a pointer such as `asset:12` or `file:7`, or a bare files-collection ID. */
export const pieceFileId = z
  .union([z.string(), z.number()])
  .describe(
    'The file to use: its pointer exactly as shown, such as asset:12 (a file attached in this chat) or file:7.',
  );

/** A stored file a piece action takes, with an optional new name for it. */
export const pieceFileInput = z.object({
  fileId: pieceFileId,
  name: z.string().optional().meta({ description: 'The file name; defaults to the stored one.' }),
});

/** What a piece returns for a file it saved. `id` is the pointer in a chat with no files collection. */
export const savedPieceFile = z.object({
  id: z.union([z.string(), z.number()]),
  filename: z.string(),
  mimeType: z.string(),
  /** Bytes. */
  size: z.number(),
  url: z.string().optional(),
});

export type SavedPieceFile = z.output<typeof savedPieceFile>;

const pieceTool = new AsyncLocalStorage<ToolCtx>();

/** Runs a piece action with its tool context, so a file it saves can land in the current chat. */
export function runPieceTool<T>(ctx: ToolCtx, run: () => T): T {
  return pieceTool.run(ctx, run);
}

function chatTarget(req: FrogBotRequest): ToolCtx | undefined {
  const ctx = pieceTool.getStore();

  if (!ctx || ctx.req !== req || ctx.agent.chatId === undefined) return undefined;

  return req.frogbot.config?.chat?.enabled ? ctx : undefined;
}

function requireFilesSlug(req: FrogBotRequest, piece: string): string {
  const slug = req.frogbot.config?.files?.slug;

  if (!slug) {
    throw new Error(
      `[frogbot] ${piece} requires a files collection. Add an upload collection with \`file: true\`.`,
    );
  }

  return slug;
}

/**
 * The collection a piece saves its files to: the files collection, or inside a chat with none,
 * the chat assets collection. Call it before outside work to fail early.
 */
export function filesCollectionSlug(req: FrogBotRequest, piece: string): string {
  const chat = req.frogbot.config?.files?.slug
    ? undefined
    : chatTarget(req)?.req.frogbot.config.chat;

  return chat?.enabled ? chat.assetsSlug : requireFilesSlug(req, piece);
}

type StoredFile = { collection: string; doc: PieceFile; pointer: FilePointer };

async function findStoredFile(
  req: FrogBotRequest,
  piece: string,
  { id, overrideAccess, depth }: { id: DocID; overrideAccess: boolean; depth?: number },
): Promise<StoredFile> {
  if (looksLikePointer(id)) {
    const pointer = parsePointer(id);
    const chatId = chatTarget(req)?.agent.chatId;

    return { ...(await findRunFile({ req, pointer, overrideAccess, chatId, depth })), pointer };
  }

  const collection = requireFilesSlug(req, piece);
  const pointer: FilePointer = { role: 'file', id: String(id) };

  try {
    const doc = await req.frogbot.findByID({ collection, id, depth, req, overrideAccess });

    return { collection, doc, pointer };
  } catch (error) {
    throw fileReadError(error, formatPointer(pointer));
  }
}

function withPointerId({ doc, pointer }: StoredFile): PieceFile {
  return pointer.role === 'asset' ? { ...doc, id: formatPointer(pointer) } : doc;
}

/**
 * Reads a file by pointer (`asset:12`, `file:7`) or by bare ID, which names the files collection.
 * With `overrideAccess: false` the person's access applies. A trusted run (`overrideAccess: true`)
 * reads `asset:` pointers only from the chat it runs in, and none outside a chat.
 */
export async function findPieceFile(
  req: FrogBotRequest,
  piece: string,
  args: { overrideAccess: boolean; id: DocID; depth?: number },
): Promise<PieceFile> {
  return withPointerId(await findStoredFile(req, piece, args));
}

/** A piece file's document with its stored bytes, name, type and pointer. */
export type PieceFileContent = {
  doc: PieceFile;
  /** The file's pointer, `asset:<id>` or `file:<id>`, whatever form the input took. */
  pointer: string;
  data: Buffer;
  filename: string;
  mimeType: string;
};

/**
 * Reads a file's document with `findPieceFile`'s access rules, then its bytes from storage, never
 * over HTTP, so it works in a chat turn or job whose request carries no credentials. The read stops
 * with the turn, gives up after `timeoutMs` (30 seconds by default) and refuses a file over `maxBytes`.
 */
export async function readPieceFile(
  req: FrogBotRequest,
  piece: string,
  args: { overrideAccess: boolean; id: DocID; maxBytes?: number; timeoutMs?: number },
): Promise<PieceFileContent> {
  const stored = await findStoredFile(req, piece, { ...args, depth: 0 });
  const file = await readRunFileBytes({
    req,
    collection: stored.collection,
    doc: stored.doc,
    pointer: stored.pointer,
    maxBytes: args.maxBytes,
    timeoutMs: args.timeoutMs,
  });

  return {
    doc: withPointerId(stored),
    pointer: formatPointer(stored.pointer),
    data: file.data,
    filename: file.filename,
    mimeType: file.mimeType,
  };
}

/** A file a piece saves. */
export type NewPieceFile = { data: Uint8Array; name: string; mimeType?: string };

/**
 * Saves a piece's output file to the files collection, or inside a chat with none, as a chat asset
 * whose `id` is its pointer.
 */
export async function createPieceFile(
  req: FrogBotRequest,
  piece: string,
  { overrideAccess, file }: { overrideAccess: boolean; file: NewPieceFile },
): Promise<SavedPieceFile> {
  req.signal?.throwIfAborted();

  const data = Buffer.isBuffer(file.data)
    ? file.data
    : Buffer.from(file.data.buffer, file.data.byteOffset, file.data.byteLength);

  const mimeType = file.mimeType ?? 'application/octet-stream';
  const size = data.byteLength;
  const ctx = req.frogbot.config?.files?.slug ? undefined : chatTarget(req);

  const saved: PieceFile = ctx
    ? await saveAssetFile({ ctx, filename: file.name, mimeType, data })
    : await req.frogbot.create({
        collection: requireFilesSlug(req, piece),
        data: {},
        file: { data, mimetype: mimeType, name: file.name, size },
        req,
        overrideAccess,
      });

  return {
    id: saved.id,
    filename: typeof saved.filename === 'string' ? saved.filename : file.name,
    mimeType,
    size,
    ...(typeof saved.url === 'string' ? { url: saved.url } : {}),
  };
}

async function saveAssetFile(args: SaveChatAssetProps): Promise<PieceFile> {
  const asset = await saveChatAsset(args);

  return { ...asset, id: asset.pointer };
}
