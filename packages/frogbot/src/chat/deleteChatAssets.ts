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

const DELETING = 'frogbotDeletingChats';

function deletingChats(req: FrogBotRequest): Set<string> {
  const current = req.context[DELETING];

  if (current instanceof Set) return current as Set<string>;

  const created = new Set<string>();
  req.context[DELETING] = created;

  return created;
}

/**
 * Deletes a chat's assets and their stored files when the chat is deleted for good. An asset that
 * another chat of the same person still references, such as a branch, moves to that chat instead,
 * so it keeps its files.
 */
export function deleteChatAssets({
  chatsSlug,
  messagesSlug,
  assetsSlug,
}: DeleteChatAssetsProps): CollectionBeforeDeleteHook {
  return async ({ id, req }) => {
    const deleting = deletingChats(req);
    deleting.add(String(id));

    const { docs } = await req.frogbot.find({
      collection: assetsSlug,
      where: { chat: { equals: id } },
      select: { createdAt: true },
      depth: 0,
      pagination: false,
      req,
      overrideAccess: true,
    });

    if (docs.length === 0) return;

    const kept = await otherChatReferences({
      req,
      chatsSlug,
      messagesSlug,
      chatId: id,
      deleting,
      assets: new Map(docs.map((doc) => [String(doc.id), doc.id])),
      since: earliest(docs.map((doc) => doc.createdAt)),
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

async function otherChatReferences({
  req,
  chatsSlug,
  messagesSlug,
  chatId,
  deleting,
  assets,
  since,
}: {
  req: FrogBotRequest;
  chatsSlug: string;
  messagesSlug: string;
  chatId: DocID;
  deleting: Set<string>;
  assets: Map<string, DocID>;
  since?: string;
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
    trash: true,
  });

  const user = docID(chat?.user);

  if (user === undefined) return kept;

  for (let after: DocID | undefined; ;) {
    const result = await req.frogbot.find({
      collection: messagesSlug,
      where: {
        and: [
          { chat: { not_equals: chatId } },
          { 'chat.user': { equals: user } },
          ...(since ? [{ createdAt: { greater_than_equal: since } }] : []),
          ...(after !== undefined ? [{ id: { greater_than: after } }] : []),
        ],
      },
      select: { chat: true, parts: true },
      depth: 0,
      limit: PAGE,
      page: 1,
      sort: 'id',
      req,
      overrideAccess: true,
      trash: true,
    });

    for (const message of result.docs) {
      const target = docID(message.chat);

      if (target === undefined || deleting.has(String(target))) continue;

      for (const part of Array.isArray(message.parts) ? message.parts : []) {
        for (const id of referencedAssets(part)) {
          const asset = assets.get(id);

          if (asset !== undefined && !kept.has(asset)) kept.set(asset, target);
        }
      }
    }

    const last = result.docs.at(-1);

    if (!result.hasNextPage || !last) return kept;

    after = last.id;
  }
}

const ASSET_POINTERS = /(?<![A-Za-z0-9_-])asset:([A-Za-z0-9_-]{1,64})(?![A-Za-z0-9_-])/g;

function referencedAssets(part: unknown): string[] {
  if (typeof part !== 'object' || part === null) return [];

  const { type, id } = part as { type?: unknown; id?: unknown };
  const ids =
    type === 'file-reference' && (typeof id === 'string' || typeof id === 'number')
      ? [String(id)]
      : [];

  for (const [, asset] of (JSON.stringify(part) ?? '').matchAll(ASSET_POINTERS)) ids.push(asset);

  return ids;
}

function earliest(values: unknown[]): string | undefined {
  const times = values.filter((value): value is string => typeof value === 'string').sort();

  return times[0];
}

function docID(value: unknown): DocID | undefined {
  if (typeof value === 'string' || typeof value === 'number') return value;

  return typeof value === 'object' && value !== null && 'id' in value ? docID(value.id) : undefined;
}
