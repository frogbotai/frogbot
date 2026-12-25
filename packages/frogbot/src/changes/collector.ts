import type { CollectionAfterChangeHook, PayloadRequest } from 'payload';

/** One write `collectWrite` saw while a collector was on: the record before and as saved. */
export type CollectedChange = {
  collection: string;
  id: number | string;
  previousDoc: Record<string, unknown>;
  doc: Record<string, unknown>;
};

const KEY = 'frogbotChanges';

/**
 * Runs first among a collection's `afterChange` hooks, so the writes of one call are collected in
 * the order they were saved, even when an app hook writes the same record again.
 */
export const collectWrite: CollectionAfterChangeHook = ({ collection, doc, previousDoc, req }) => {
  const list = req.context[KEY];

  if (Array.isArray(list)) list.push({ collection: collection.slug, id: doc.id, previousDoc, doc });

  return doc;
};

function merged(changes: CollectedChange[]): CollectedChange[] {
  const byRecord = new Map<string, CollectedChange>();

  for (const change of changes) {
    const key = `${change.collection}:${change.id}`;
    const first = byRecord.get(key);

    byRecord.set(key, first ? { ...first, doc: change.doc } : change);
  }

  return [...byRecord.values()];
}

function readsFallback(req: PayloadRequest): boolean {
  return Boolean(req.payload.config.localization) && Boolean(req.locale) && req.locale !== 'all';
}

async function withoutFallback(
  req: PayloadRequest,
  change: CollectedChange,
): Promise<CollectedChange> {
  const doc = await req.payload
    .findByID({
      collection: change.collection,
      id: change.id,
      depth: 0,
      locale: req.locale!,
      fallbackLocale: false,
      draft: Boolean(req.payload.collections[change.collection]?.config.versions?.drafts),
      overrideAccess: true,
      showHiddenFields: true,
      disableErrors: true,
      req,
    })
    .catch(() => null);

  return doc ? { ...change, doc } : change;
}

/**
 * Runs `write` with the collector on `req`, and returns what it saved: per record, the
 * `previousDoc` of its first write and the `doc` of its last. Writes the app's hooks make during
 * `write` are collected too, so callers keep only the records they wrote. In a localized app the
 * saved `doc` is read again without fallback, as `previousDoc` is, so a value the record only
 * shows from another locale isn't taken for a change.
 */
export async function collectChanges<T>(
  req: PayloadRequest,
  write: () => Promise<T>,
): Promise<{ result: T; changes: CollectedChange[] }> {
  const outer = req.context[KEY];
  const changes: CollectedChange[] = [];

  req.context[KEY] = changes;

  try {
    const result = await write();
    const saved = merged(changes);

    return {
      result,
      changes: readsFallback(req)
        ? await Promise.all(saved.map((change) => withoutFallback(req, change)))
        : saved,
    };
  } finally {
    req.context[KEY] = outer;
  }
}
