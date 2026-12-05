import { AsyncLocalStorage } from 'node:async_hooks';

import { z } from 'zod';

import { saveChatAsset } from '../chat/saveAsset.js';
import type { DocID } from '../collections/config/types.js';
import { frogbotError } from '../errors/catalog.js';
import type { ToolCtx } from '../tools/types.js';
import type { TypeWithID } from '../types/generated.js';
import type { FrogBotRequest } from '../types/request.js';
import {
  type FilePointer,
  formatPointer,
  looksLikePointer,
  parsePointer,
} from '../uploads/pointer.js';
import { fileReadError, pointerCollection } from '../uploads/readPointer.js';
import { readStoredBytes } from '../uploads/storedFile.js';

/**
 * A document in the files collection. Its shape is the same whatever collections the app declares.
 * A file saved as a chat asset (in a chat with no files collection) has its pointer, `asset:<id>`, as `id`.
 */
export type PieceFile = TypeWithID & Record<string, unknown>;

export type PieceFileArgs = {
  overrideAccess: boolean;
  /** @deprecated The first argument is the request. This one is ignored. */
  req?: FrogBotRequest;
};

/** A piece's file input: a pointer such as `asset:12` or `file:7`, or a bare files-collection ID. */
export const pieceFileId = z
  .union([z.string(), z.number()])
  .describe(
    'The file to use: its pointer exactly as shown, such as asset:12 (a file attached in this chat) or file:7.',
  );

/** What a piece returns for a file it saved. `id` is the pointer in a chat with no files collection. */
export const savedPieceFile = z.object({
  id: z.union([z.string(), z.number()]),
  filename: z.string(),
  url: z.string().optional(),
});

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

async function readDoc(label: string, read: () => Promise<PieceFile>): Promise<PieceFile> {
  try {
    return await read();
  } catch (error) {
    throw fileReadError(error, label);
  }
}

async function findAsset(
  req: FrogBotRequest,
  collection: string,
  id: string,
  { overrideAccess, depth }: { overrideAccess: boolean; depth?: number },
): Promise<PieceFile> {
  const label = formatPointer({ role: 'asset', id });

  if (!overrideAccess) {
    return readDoc(label, () =>
      req.frogbot.findByID({ collection, id, depth, req, overrideAccess: false }),
    );
  }

  const chatId = chatTarget(req)?.agent.chatId;

  if (chatId === undefined) {
    throw frogbotError(
      'chat.file-forbidden',
      `File '${label}' is a chat attachment, and a run outside a chat (such as a schedule) can't read one. Save it to the files collection and use its file: pointer.`,
    );
  }

  const { docs } = await req.frogbot.find({
    collection,
    where: { and: [{ id: { equals: id } }, { chat: { equals: chatId } }] },
    depth: depth ?? 0,
    limit: 1,
    pagination: false,
    req,
    overrideAccess: true,
  });

  const [doc] = docs;

  if (!doc) throw frogbotError('chat.file-not-found', `File '${label}' not found in this chat.`);

  return doc;
}

async function findStoredFile(
  req: FrogBotRequest,
  piece: string,
  { id, overrideAccess, depth }: { id: DocID; overrideAccess: boolean; depth?: number },
): Promise<StoredFile> {
  if (!looksLikePointer(id)) {
    const collection = requireFilesSlug(req, piece);
    const pointer: FilePointer = { role: 'file', id: String(id) };
    const doc = await readDoc(formatPointer(pointer), () =>
      req.frogbot.findByID({ collection, id, depth, req, overrideAccess }),
    );

    return { collection, doc, pointer };
  }

  const pointer = parsePointer(id);
  const collection = pointerCollection(req, pointer);
  const doc =
    pointer.role === 'asset'
      ? await findAsset(req, collection, pointer.id, { overrideAccess, depth })
      : await readDoc(formatPointer(pointer), () =>
          req.frogbot.findByID({ collection, id: pointer.id, depth, req, overrideAccess }),
        );

  return { collection, doc, pointer };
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
  args: PieceFileArgs & { id: DocID; depth?: number },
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
  args: PieceFileArgs & { id: DocID; maxBytes?: number; timeoutMs?: number },
): Promise<PieceFileContent> {
  const stored = await findStoredFile(req, piece, { ...args, depth: 0 });
  const { doc, collection } = stored;
  const pointer = formatPointer(stored.pointer);
  const { filename, mimeType, prefix } = doc;

  if (typeof filename !== 'string') {
    throw frogbotError('chat.file-unavailable', `File '${pointer}' is unavailable.`);
  }

  const data = await readStoredBytes({
    req,
    collection,
    doc: {
      id: doc.id,
      filename,
      filesize: doc.filesize,
      ...(typeof prefix === 'string' ? { prefix } : {}),
    },
    label: pointer,
    signal: req.signal,
    maxBytes: args.maxBytes,
    timeoutMs: args.timeoutMs,
  });

  return {
    doc: withPointerId(stored),
    pointer,
    data,
    filename,
    mimeType: typeof mimeType === 'string' ? mimeType : 'application/octet-stream',
  };
}

/** A file a piece saves. Either type spelling works; `size` defaults to the data's length. */
export type PieceFileInput = {
  data: Uint8Array;
  name: string;
  mimeType?: string;
  mimetype?: string;
  size?: number;
};

/**
 * Saves a piece's output file to the files collection, or inside a chat with none, as a chat asset
 * whose `id` is its pointer.
 */
export async function createPieceFile(
  req: FrogBotRequest,
  piece: string,
  { overrideAccess, file }: PieceFileArgs & { file: PieceFileInput },
): Promise<PieceFile> {
  req.signal?.throwIfAborted();

  const data = Buffer.isBuffer(file.data)
    ? file.data
    : Buffer.from(file.data.buffer, file.data.byteOffset, file.data.byteLength);

  const mimetype = file.mimeType ?? file.mimetype ?? 'application/octet-stream';
  const ctx = req.frogbot.config?.files?.slug ? undefined : chatTarget(req);

  if (!ctx) {
    return req.frogbot.create({
      collection: requireFilesSlug(req, piece),
      data: {},
      file: { data, mimetype, name: file.name, size: file.size ?? data.byteLength },
      req,
      overrideAccess,
    });
  }

  const asset = await saveChatAsset({ ctx, filename: file.name, mimeType: mimetype, data });

  return { ...asset, id: asset.pointer };
}
