import type { PayloadRequest } from 'payload';

type Doc = Record<string, unknown> & { id: number | string };

type Batch = { ids: Set<string>; result: Promise<Map<string, Doc>> };

const batches = new WeakMap<object, Map<string, Batch>>();

/**
 * Looks a chip's record up with the reader's access. Every lookup for one collection made in the
 * same tick of one request shares a single `find`, so a document with many chips, or a list of
 * documents, costs one query per collection.
 */
export function lookup(args: {
  collection: string;
  id: number | string;
  overrideAccess: boolean;
  req: PayloadRequest;
}): Promise<Doc | undefined> {
  const { collection, id, overrideAccess, req } = args;
  const key = `${collection}\u0000${overrideAccess}`;
  const forRequest = batches.get(req) ?? new Map<string, Batch>();

  batches.set(req, forRequest);

  let batch = forRequest.get(key);

  if (!batch) {
    const ids = new Set<string>();

    const result = Promise.resolve().then(async () => {
      forRequest.delete(key);

      const localization = req.payload.config.localization;
      const { docs } = await req.payload.find({
        collection,
        depth: 0,
        ...(req.locale === 'all' && localization
          ? { locale: localization.defaultLocale, user: req.user }
          : { req }),
        limit: ids.size,
        overrideAccess,
        pagination: false,
        where: { id: { in: [...ids] } },
      });

      return new Map((docs as Doc[]).map((doc) => [String(doc.id), doc]));
    });

    batch = { ids, result: result.catch(() => new Map<string, Doc>()) };
    forRequest.set(key, batch);
  }

  batch.ids.add(String(id));

  return batch.result.then((found) => found.get(String(id)));
}
