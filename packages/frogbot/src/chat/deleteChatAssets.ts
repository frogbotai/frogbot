import { pagedDelete } from '../collections/bulkDelete.js';
import type { CollectionBeforeDeleteHook, DocID } from '../collections/config/types.js';
import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';

type DeleteChatAssetsProps = {
  chatsSlug: string;
  messagesSlug: string;
  assetsSlug: string;
};

const PAGE = 200;

/**
 * Deletes a chat's assets and their stored files when the chat is deleted for good. An asset a
 * branch of the chat still references moves to that branch instead, so the branch keeps its files.
 */
export function deleteChatAssets({
  chatsSlug,
  messagesSlug,
  assetsSlug,
}: DeleteChatAssetsProps): CollectionBeforeDeleteHook {
  return async ({ id, req }) => {
    const { docs } = await req.frogbot.find({
      collection: assetsSlug,
      where: { chat: { equals: id } },
      select: {},
      depth: 0,
      pagination: false,
      req,
      overrideAccess: true,
    });

    if (docs.length === 0) return;

    const kept = await branchReferences({
      req,
      chatsSlug,
      messagesSlug,
      chatId: id,
      assets: new Map(docs.map((doc) => [String(doc.id), doc.id])),
    });

    for (const [asset, chat] of kept) {
      await req.frogbot.update({
        collection: assetsSlug,
        id: asset,
        data: { chat },
        depth: 0,
        req,
        overrideAccess: true,
      });
    }

    const result = await pagedDelete(toPayloadRequest(req).payload)({
      collection: assetsSlug,
      where: {
        and: [
          { chat: { equals: id } },
          ...(kept.size ? [{ id: { not_in: [...kept.keys()] } }] : []),
        ],
      },
      req,
      overrideAccess: true,
      depth: 0,
    });

    const [error] = result.errors;

    if (error) {
      throw new Error(`[frogbot] Could not delete the assets of chat ${id}: ${error.message}`);
    }
  };
}

async function branchReferences({
  req,
  chatsSlug,
  messagesSlug,
  chatId,
  assets,
}: {
  req: FrogBotRequest;
  chatsSlug: string;
  messagesSlug: string;
  chatId: DocID;
  assets: Map<string, DocID>;
}): Promise<Map<DocID, DocID>> {
  const kept = new Map<DocID, DocID>();
  const chat = await req.frogbot.findByID({
    collection: chatsSlug,
    id: chatId,
    select: { user: true },
    depth: 0,
    req,
    overrideAccess: true,
    disableErrors: true,
  });

  const user = docID(chat?.user);

  if (user === undefined) return kept;

  for (let page = 1; ; page += 1) {
    const result = await req.frogbot.find({
      collection: messagesSlug,
      where: {
        and: [
          { id: { like: 'branch-' } },
          { chat: { not_equals: chatId } },
          { 'chat.user': { equals: user } },
        ],
      },
      select: { chat: true, parts: true },
      depth: 0,
      limit: PAGE,
      page,
      sort: 'id',
      req,
      overrideAccess: true,
    });

    for (const message of result.docs) {
      for (const part of Array.isArray(message.parts) ? message.parts : []) {
        const asset = assets.get(referencedAsset(part) ?? '');

        if (asset !== undefined && !kept.has(asset)) kept.set(asset, message.chat as DocID);
      }
    }

    if (!result.hasNextPage) return kept;
  }
}

function referencedAsset(part: unknown): string | undefined {
  if (typeof part !== 'object' || part === null) return undefined;

  const { type, id } = part as { type?: unknown; id?: unknown };

  return type === 'file-reference' && (typeof id === 'string' || typeof id === 'number')
    ? String(id)
    : undefined;
}

function docID(value: unknown): DocID | undefined {
  if (typeof value === 'string' || typeof value === 'number') return value;

  return typeof value === 'object' && value !== null && 'id' in value ? docID(value.id) : undefined;
}
