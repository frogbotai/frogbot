import { pagedDelete } from '../collections/bulkDelete.js';
import type { CollectionBeforeDeleteHook, DocID } from '../collections/config/types.js';
import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';
import { POINTER_ID_SOURCE } from '../uploads/pointer.js';

/** A per-chat collection whose documents can name a chat asset. */
export type AssetReferenceSource = {
  collection: string;
  /** The relationship to the chats collection. Defaults to `chat`. */
  chatField?: string;
  /** Fields scanned for `asset:<id>` text and `file-reference` parts. */
  fields?: string[];
  /** Relationship fields to the assets collection, read as asset ids. */
  relationships?: string[];
};

export type DeleteChatAssetsProps = {
  chatsSlug: string;
  messagesSlug: string;
  assetsSlug: string;
  /** Collections other than messages whose documents can name an asset, such as artifacts. */
  sources?: AssetReferenceSource[];
};

const PAGE = 200;

const DELETING = 'frogbotDeletingChats';

function detachedKey(chat: DocID): string {
  return `frogbotDetachedAssets:${chat}`;
}

/** Keep references from detached content only for the duration of this chat's deletion. */
export function keepDetachedAssets(
  req: FrogBotRequest,
  chat: DocID,
  doc: Record<string, unknown>,
): void {
  const refs = (req.context[detachedKey(chat)] ??= new Set<string>()) as Set<string>;

  for (const asset of listOf(doc.assets)) {
    const id = docID(asset);

    if (id !== undefined) refs.add(String(id));
  }

  for (const id of referencedAssets(doc.content)) refs.add(id);

  const content = JSON.stringify(doc.content) ?? '';

  for (const [, url] of content.matchAll(/["'(\s]((?:https?:\/)?\/[^\s"'<>\\()]+)/g)) {
    refs.add(url);
  }
}

function deletingChats(req: FrogBotRequest): Set<string> {
  const current = req.context[DELETING];

  if (current instanceof Set) return current as Set<string>;

  const created = new Set<string>();
  req.context[DELETING] = created;

  return created;
}

/**
 * Deletes a chat's assets and their stored files when the chat is deleted for good. An asset that
 * another chat of the same person still references, in a message or in a document of `sources`,
 * moves to that chat instead. A detached artifact keeps its uploads with their original owners.
 * Run after detaching artifacts and before deleting messages, or a bulk delete strands assets.
 */
export function deleteChatAssets({
  chatsSlug,
  messagesSlug,
  assetsSlug,
  sources = [],
}: DeleteChatAssetsProps): CollectionBeforeDeleteHook {
  const scanned: AssetReferenceSource[] = [
    { collection: messagesSlug, fields: ['parts'] },
    ...sources,
  ];

  return async ({ id, req }) => {
    const deleting = deletingChats(req);
    deleting.add(String(id));

    const detached = req.context[detachedKey(id)] as Set<string> | undefined;
    delete req.context[detachedKey(id)];

    const { docs } = await req.frogbot.find({
      collection: assetsSlug,
      where: { chat: { equals: id } },
      select: { createdAt: true, ...(detached ? { url: true, filename: true } : {}) },
      depth: 0,
      pagination: false,
      req,
      overrideAccess: true,
    });

    if (docs.length === 0) return;

    const kept = await otherChatReferences({
      req,
      chatsSlug,
      sources: scanned,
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

    if (detached) {
      for (const asset of docs) {
        if (kept.has(asset.id)) continue;
        if (!detached.has(String(asset.id)) && !detached.has(String(asset.url))) continue;

        await req.frogbot.db.updateOne({
          collection: assetsSlug,
          id: asset.id,
          data: { chat: null },
          req: toPayloadRequest(req),
          returning: false,
        });
      }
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
  sources,
  chatId,
  deleting,
  assets,
  since,
}: {
  req: FrogBotRequest;
  chatsSlug: string;
  sources: AssetReferenceSource[];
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

  for (const source of sources) {
    await scanSource({ req, source, user, chatId, since }, (target, ids) => {
      if (deleting.has(String(target))) return;

      for (const id of ids) {
        const asset = assets.get(id);

        if (asset !== undefined && !kept.has(asset)) kept.set(asset, target);
      }
    });
  }

  return kept;
}

async function scanSource(
  {
    req,
    source,
    user,
    chatId,
    since,
  }: {
    req: FrogBotRequest;
    source: AssetReferenceSource;
    user: DocID;
    chatId: DocID;
    since?: string;
  },
  found: (chat: DocID, ids: string[]) => void,
): Promise<void> {
  const { collection, chatField = 'chat', fields = [], relationships = [] } = source;
  const select = Object.fromEntries(
    [chatField, ...fields, ...relationships].map((field) => [field, true as const]),
  );

  for (let after: DocID | undefined; ;) {
    const result = await req.frogbot.find({
      collection,
      where: {
        and: [
          { [chatField]: { not_equals: chatId } },
          { [`${chatField}.user`]: { equals: user } },
          ...(since ? [{ updatedAt: { greater_than_equal: since } }] : []),
          ...(after !== undefined ? [{ id: { greater_than: after } }] : []),
        ],
      },
      select,
      depth: 0,
      limit: PAGE,
      page: 1,
      sort: 'id',
      req,
      overrideAccess: true,
      trash: true,
    });

    for (const doc of result.docs) {
      const target = docID(doc[chatField]);

      if (target === undefined) continue;

      found(target, [
        ...fields.flatMap((field) => listOf(doc[field]).flatMap(referencedAssets)),
        ...relationships.flatMap((field) =>
          listOf(doc[field]).flatMap((value) => {
            const id = docID(value);

            return id === undefined ? [] : [String(id)];
          }),
        ),
      ]);
    }

    const last = result.docs.at(-1);

    if (!result.hasNextPage || !last) return;

    after = last.id;
  }
}

function listOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;

  return value === undefined || value === null ? [] : [value];
}

const ASSET_POINTERS = new RegExp(
  `(?<![A-Za-z0-9_-])asset:(${POINTER_ID_SOURCE})(?![A-Za-z0-9_-])`,
  'g',
);

function referencedAssets(part: unknown): string[] {
  const { type, id } =
    typeof part === 'object' && part !== null ? (part as { type?: unknown; id?: unknown }) : {};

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
