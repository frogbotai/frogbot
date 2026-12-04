import { AsyncLocalStorage } from 'node:async_hooks';

import { saveChatAsset } from '../chat/saveAsset.js';
import type { DocID } from '../collections/config/types.js';
import type { ToolCtx } from '../tools/types.js';
import type { TypeWithID } from '../types/generated.js';
import type { FrogBotRequest } from '../types/request.js';
import { formatPointer, looksLikePointer, parsePointer } from '../uploads/pointer.js';
import { pointerCollection } from '../uploads/readPointer.js';
import { storedCollection, storedFileReader } from '../uploads/storedFile.js';

/**
 * A document in the files collection. Its shape is the same whatever collections the app declares.
 * A file saved as a chat asset (in a chat with no files collection) has its pointer, `asset:<id>`, as `id`.
 */
export type PieceFile = TypeWithID & Record<string, unknown>;

type PieceFileArgs = {
  overrideAccess: boolean;
  req?: FrogBotRequest;
};

const pieceTool = new AsyncLocalStorage<ToolCtx>();

const READ_TIMEOUT_MS = 30_000;

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error('The file read was stopped.');
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(abortReason(signal));

    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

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

async function findStoredFile(
  req: FrogBotRequest,
  piece: string,
  args: PieceFileArgs & { id: DocID; depth?: number },
): Promise<{ collection: string; doc: PieceFile; pointerId?: string }> {
  if (!looksLikePointer(args.id)) {
    const collection = requireFilesSlug(req, piece);

    return { collection, doc: await req.frogbot.findByID({ ...args, collection }) };
  }

  const pointer = parsePointer(args.id);
  const collection = pointerCollection(req, pointer);
  const doc: PieceFile =
    pointer.role === 'asset'
      ? await findAsset(req, collection, pointer.id, args)
      : await req.frogbot.findByID({ ...args, id: pointer.id, collection });

  return {
    collection,
    doc,
    ...(pointer.role === 'asset' ? { pointerId: formatPointer(pointer) } : {}),
  };
}

async function findAsset(
  req: FrogBotRequest,
  collection: string,
  id: string,
  args: PieceFileArgs & { depth?: number },
): Promise<PieceFile> {
  if (!args.overrideAccess) {
    return req.frogbot.findByID({ ...args, id, collection, overrideAccess: false });
  }

  const chatId = chatTarget(req)?.agent.chatId;
  const { docs } =
    chatId === undefined
      ? { docs: [] }
      : await req.frogbot.find({
          collection,
          where: { and: [{ id: { equals: id } }, { chat: { equals: chatId } }] },
          depth: args.depth ?? 0,
          limit: 1,
          pagination: false,
          req,
          overrideAccess: true,
        });

  const [doc] = docs;

  if (!doc) throw new Error(`[frogbot] File 'asset:${id}' not found in this chat.`);

  return doc;
}

/** Reads a file by pointer (`asset:12`, `file:7`) or by bare ID, which names the files collection. */
export async function findPieceFile(
  req: FrogBotRequest,
  piece: string,
  args: PieceFileArgs & { id: DocID; depth?: number },
): Promise<PieceFile> {
  const { doc, pointerId } = await findStoredFile(req, piece, args);

  return pointerId ? { ...doc, id: pointerId } : doc;
}

/** A piece file's document with its stored bytes, name and type. */
export type PieceFileContent = {
  doc: PieceFile;
  data: Buffer;
  filename: string;
  mimeType: string;
};

/**
 * Reads a file's document with `findPieceFile`, then its bytes from storage, never over HTTP, so it
 * works in a chat turn or job whose request carries no credentials. The access check is the
 * document read, with the action's `overrideAccess`.
 */
export async function readPieceFile(
  req: FrogBotRequest,
  piece: string,
  args: PieceFileArgs & { id: DocID; maxBytes?: number; timeoutMs?: number },
): Promise<PieceFileContent> {
  const { maxBytes, timeoutMs = READ_TIMEOUT_MS, ...findArgs } = args;
  const { collection, doc, pointerId } = await findStoredFile(req, piece, {
    ...findArgs,
    depth: 0,
  });

  const { filename, mimeType, prefix, filesize } = doc;

  if (typeof filename !== 'string') throw new Error(`File '${args.id}' is unavailable.`);

  if (maxBytes !== undefined && typeof filesize === 'number' && filesize > maxBytes) {
    throw new Error(`File '${args.id}' is larger than ${maxBytes} bytes.`);
  }

  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout;

  signal.throwIfAborted();

  const read = storedFileReader({
    req,
    collection: await storedCollection({ req, slug: collection }),
    signal,
  });

  const data = await abortable(
    read({ id: doc.id, filename, ...(typeof prefix === 'string' ? { prefix } : {}) }),
    signal,
  ).catch((error: unknown) => {
    if (signal.aborted) throw abortReason(signal);

    throw new Error(`File '${args.id}' is unavailable.`, { cause: error });
  });

  return {
    doc: pointerId ? { ...doc, id: pointerId } : doc,
    data: Buffer.from(data.buffer, data.byteOffset, data.byteLength),
    filename,
    mimeType: typeof mimeType === 'string' ? mimeType : 'application/octet-stream',
  };
}

export async function createPieceFile(
  req: FrogBotRequest,
  piece: string,
  args: PieceFileArgs & { file: { data: Buffer; mimetype: string; name: string; size: number } },
): Promise<PieceFile> {
  const ctx = req.frogbot.config?.files?.slug ? undefined : chatTarget(req);

  if (!ctx) {
    return req.frogbot.create({ ...args, collection: requireFilesSlug(req, piece), data: {} });
  }

  const asset = await saveChatAsset({
    ctx,
    filename: args.file.name,
    mimeType: args.file.mimetype,
    data: args.file.data,
  });

  return { ...asset, id: formatPointer({ role: 'asset', id: asset.id }) };
}
