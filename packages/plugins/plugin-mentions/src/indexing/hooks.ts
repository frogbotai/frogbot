import type {
  CollectionAfterChangeHook,
  CollectionBeforeDeleteHook,
  FrogBotRequest,
  Where,
} from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';

import { queueWakes } from '../agents/queue.js';
import { notifyPeople } from '../people.js';
import type { MentionsConfig } from '../types.js';
import { scanDocument } from './scan.js';
import { type Origin, syncRows } from './sync.js';

type Id = number | string;

type Doc = Record<string, unknown> & { id: Id };

/** Set in `context` by the plugin's own writes, so they index nothing. */
export const MENTIONS_WRITE = 'mentionsWrite';

function localeOf(req: FrogBotRequest): null | string {
  const payloadReq = toPayloadRequest(req);

  if (!payloadReq.payload.config.localization) return null;

  return typeof payloadReq.locale === 'string' ? payloadReq.locale : null;
}

/** Where the rich text of `doc`, saved in `collection`, links: the record, or for a comment the record it's on. */
export function originOf(
  config: MentionsConfig,
  req: FrogBotRequest,
  collection: string,
  doc: Doc,
): null | Origin {
  if (collection !== config.commentsSlug) {
    return { source: { relationTo: collection, value: doc.id } };
  }

  const target = doc.collection;
  const documentId = doc.documentId;

  if (typeof target !== 'string' || !config.sources.includes(target)) return null;
  if (typeof documentId !== 'string' && typeof documentId !== 'number') return null;

  const payload = toPayloadRequest(req).payload;
  const idType = payload.collections[target]?.customIDType ?? payload.db.defaultIDType;
  const value = idType === 'number' ? Number(documentId) : String(documentId);

  return { comment: doc.id, source: { relationTo: target, value } };
}

async function setTrashed(
  config: MentionsConfig,
  req: FrogBotRequest,
  where: Where,
  trashed: boolean,
) {
  await req.frogbot.update({
    collection: config.slug,
    context: { [MENTIONS_WRITE]: true },
    data: { trashed },
    depth: 0,
    overrideAccess: true,
    req,
    where,
  });
}

async function savedValues(args: {
  collection: string;
  config: MentionsConfig;
  data: unknown;
  doc: Doc;
  req: FrogBotRequest;
}): Promise<null | Record<string, unknown>> {
  const { collection, config, doc, req } = args;
  const bodyField = typeof doc.bodyField === 'string' ? doc.bodyField : undefined;
  const keys = Object.keys(args.data ?? {}).filter(
    (key) => collection !== config.commentsSlug || key === bodyField,
  );

  if (!keys.length) return null;

  let source: Record<string, unknown> = doc;

  if (collection === config.commentsSlug && bodyField) {
    source = { [bodyField]: doc.body ?? doc[bodyField] };
  } else if (localeOf(req) !== null || keys.some((key) => !(key in doc))) {
    const locale = localeOf(req);

    source = await req.frogbot.findByID({
      collection,
      depth: 0,
      id: doc.id,
      ...(locale ? { fallbackLocale: 'none', locale } : {}),
      overrideAccess: true,
      req,
      trash: true,
    });
  }

  return Object.fromEntries(keys.filter((key) => key in source).map((key) => [key, source[key]]));
}

function sourceWhere(collection: string, id: Id): Where {
  return {
    and: [{ 'source.relationTo': { equals: collection } }, { 'source.value': { equals: id } }],
  };
}

/**
 * Re-indexes the mentions in the rich text this save wrote, then notifies the people it newly
 * mentions and queues a chat turn for each agent it newly mentions. Trashing a record hides its
 * rows, and restoring it shows them again, drafts included. Otherwise drafts and autosaves index
 * nothing: the publish does.
 */
export function indexMentions(config: MentionsConfig): CollectionAfterChangeHook {
  return async ({ collection, context, data, doc, previousDoc, req }) => {
    if (context?.[MENTIONS_WRITE]) return doc;

    const saved = doc as Doc;
    const before = previousDoc as Doc | undefined;

    if (collection.trash && Boolean(saved.deletedAt) !== Boolean(before?.deletedAt)) {
      await setTrashed(
        config,
        req,
        sourceWhere(collection.slug, saved.id),
        Boolean(saved.deletedAt),
      );
    }

    if (collection.versions?.drafts && saved._status === 'draft') return doc;

    const origin = originOf(config, req, collection.slug, { ...before, ...saved });

    if (!origin) return doc;

    const locale = localeOf(req);
    const blocks = toPayloadRequest(req).payload.config.blocks;
    const written = await savedValues({
      collection: collection.slug,
      config,
      data,
      doc: saved,
      req,
    });

    if (!written) return doc;

    const scanned = scanDocument({ blocks, data: written, fields: collection.fields, locale });
    const previous = before
      ? scanDocument({ blocks, data: before, fields: collection.fields, locale })
      : [];

    const fresh = await syncRows({
      config,
      origin,
      previous,
      req,
      scanned,
      scope: { keys: new Set(Object.keys(written)), locale },
      trashed: Boolean(saved.deletedAt),
    });

    if (fresh.length) {
      await notifyPeople({ fresh, origin, req, sourceDoc: { ...before, ...saved } });
      await queueWakes({ config, context, fresh, locale, origin, req });
    }

    return doc;
  };
}

/**
 * Deleting a record deletes the rows of its text, the rows of comments on it, and the rows that
 * link to it. Deleting a comment deletes its rows. Runs before the delete, in its transaction,
 * because the delete clears the relationships these rows are found by.
 */
export function deleteMentions(config: MentionsConfig): CollectionBeforeDeleteHook {
  return async ({ collection, id, req }) => {
    const or: Where[] = [];

    if (collection.slug === config.commentsSlug) or.push({ comment: { equals: id } });
    if (config.sources.includes(collection.slug)) or.push(sourceWhere(collection.slug, id));

    if (config.targets.includes(collection.slug)) {
      or.push({
        and: [
          { 'target.relationTo': { equals: collection.slug } },
          { 'target.value': { equals: id } },
        ],
      });
    }

    if (!or.length) return;

    await req.frogbot.delete({
      collection: config.slug,
      context: { [MENTIONS_WRITE]: true },
      overrideAccess: true,
      req,
      where: { or },
    });
  };
}
