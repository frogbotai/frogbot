import { AsyncLocalStorage } from 'node:async_hooks';

import { saveChatAsset } from '../chat/saveAsset.js';
import type { DocID } from '../collections/config/types.js';
import type { ToolCtx } from '../tools/types.js';
import type { TypeWithID } from '../types/generated.js';
import type { FrogBotRequest } from '../types/request.js';
import { formatPointer, looksLikePointer, parsePointer } from '../uploads/pointer.js';
import { pointerCollection } from '../uploads/readPointer.js';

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

/** Reads a file by pointer (`asset:12`, `file:7`) or by bare ID, which names the files collection. */
export async function findPieceFile(
  req: FrogBotRequest,
  piece: string,
  args: PieceFileArgs & { id: DocID; depth?: number },
): Promise<PieceFile> {
  if (!looksLikePointer(args.id)) {
    return req.frogbot.findByID({ ...args, collection: requireFilesSlug(req, piece) });
  }

  const pointer = parsePointer(args.id);
  const doc: PieceFile = await req.frogbot.findByID({
    ...args,
    id: pointer.id,
    collection: pointerCollection(req, pointer),
  });

  return pointer.role === 'asset' ? { ...doc, id: formatPointer(pointer) } : doc;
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
