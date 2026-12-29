import type { FrogBotRequest } from 'frogbot';
import { createDataloaderCacheKey } from 'payload';

import { type MentionCollection, mentionsOf } from '../shared.js';
import { nodeAt } from './fillChips.js';

type Doc = Record<string, unknown> & { id: number | string };

const pending = new WeakMap<object, Promise<void>>();

/** Records a chip's lookup, so `labelsSettled()` can wait for the name it fills in. */
export function track(node: object, lookedUp: Promise<void>): Promise<void> {
  pending.set(node, lookedUp);

  return lookedUp;
}

/**
 * Waits until every chip in a rich text value read in this request shows its looked-up name. A
 * field rendered from the value, such as `lexicalHTMLField()`, waits for this, so it shows the
 * same names the value does: no hidden name, and no "No access" for a record the reader can read.
 */
export async function labelsSettled(value: unknown): Promise<void> {
  await Promise.all(
    mentionsOf(value).flatMap(({ path }) => {
      const lookedUp = pending.get(nodeAt(value, path) ?? {});

      return lookedUp ? [lookedUp] : [];
    }),
  );
}

/**
 * Looks a chip's record up with the reader's access, through the request's dataloader, which
 * batches every lookup in one collection into a single `find` and drops ids that aren't valid.
 * Reads only the title field and email, so the record's own rich text, and the chips in it, are
 * never read: a record that mentions itself can't loop. `currentDepth` keeps a record loaded by a
 * batch from waiting for a name queued in that same batch, which would never finish.
 */
export async function lookup(args: {
  collection: MentionCollection;
  /** One more than the depth of the record that holds the chip. */
  currentDepth: number;
  /** The app's default locale, used when the read asks for every locale. */
  defaultLocale?: string;
  id: number | string;
  overrideAccess: boolean;
  req: FrogBotRequest;
}): Promise<Doc | undefined> {
  const { collection, currentDepth, defaultLocale = 'en', id, overrideAccess, req } = args;
  const locale = !req.locale || req.locale === 'all' ? defaultLocale : req.locale;

  const doc: unknown = await req.payloadDataLoader
    .load(
      createDataloaderCacheKey({
        collectionSlug: collection.slug,
        currentDepth,
        depth: 0,
        docID: id,
        draft: false,
        fallbackLocale: req.fallbackLocale ?? false,
        locale,
        overrideAccess,
        select: { [collection.titleField]: true, ...(collection.auth ? { email: true } : {}) },
        showHiddenFields: false,
        transactionID: req.transactionID!,
      }),
    )
    .catch(() => undefined);

  return doc && typeof doc === 'object' ? (doc as Doc) : undefined;
}
