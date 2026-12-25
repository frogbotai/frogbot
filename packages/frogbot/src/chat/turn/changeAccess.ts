import type { PayloadRequest } from 'payload';

import { fieldAtPath } from '../../changes/fields.js';
import { retitle } from '../../changes/format.js';
import { groupBy } from '../../utilities/groupBy.js';
import { isRecord } from '../../utilities/isRecord.js';
import {
  titleReadable,
  TOOL_CHANGE_PART,
  type ToolChangeData,
  type ToolChangeField,
} from './changes.js';

type Current = Record<string, unknown> | null;

const CACHE_KEY = 'frogbotChangeRecords';

function isChangeData(data: unknown): data is ToolChangeData {
  return (
    isRecord(data) &&
    typeof data.collection === 'string' &&
    (typeof data.id === 'string' || typeof data.id === 'number') &&
    Array.isArray(data.fields)
  );
}

function cacheOf(req: PayloadRequest): Map<string, Promise<Current>> {
  const cached = req.context[CACHE_KEY];

  if (cached instanceof Map) return cached as Map<string, Promise<Current>>;

  const cache = new Map<string, Promise<Current>>();

  req.context[CACHE_KEY] = cache;

  return cache;
}

function readCurrent(req: PayloadRequest, collection: string, ids: (number | string)[]) {
  const cache = cacheOf(req);
  const missing = [...new Set(ids)].filter((id) => !cache.has(`${collection}:${id}`));

  if (missing.length && req.payload.collections[collection]) {
    const found = req.payload
      .find({
        collection,
        where: { id: { in: missing } },
        depth: 0,
        pagination: false,
        overrideAccess: false,
        req,
      })
      .then(({ docs }) => docs as Record<string, unknown>[])
      .catch(() => []);

    for (const id of missing) {
      cache.set(
        `${collection}:${id}`,
        found.then((docs) => docs.find((doc) => String(doc.id) === String(id)) ?? null),
      );
    }
  }

  return (id: number | string): Promise<Current> =>
    cache.get(`${collection}:${id}`) ?? Promise.resolve(null);
}

async function viewable(
  req: PayloadRequest,
  data: ToolChangeData,
  current: Current,
): Promise<ToolChangeData> {
  const collection = req.payload.collections[data.collection]?.config;

  if (!current || !collection) {
    const { message: _message, ...rest } = data;

    return { ...rest, title: String(data.id), unavailable: true, fields: [] };
  }

  const fields = await Promise.all(
    data.fields.map(async (field): Promise<ToolChangeField> => {
      const found = await fieldAtPath({
        req,
        collection,
        overrideAccess: false,
        id: data.id,
        doc: current,
        path: field.path,
      });

      return found?.readable ? field : { path: field.path, label: field.label, denied: true };
    }),
  );

  const title = (await titleReadable({
    req,
    collection,
    overrideAccess: false,
    id: data.id,
    doc: current,
  }))
    ? data.title
    : String(data.id);

  return { ...data, title, fields: await retitle(req, fields) };
}

/**
 * A message's parts as the viewer may see them now: in each `data-record-change` part, a record
 * the viewer can no longer read becomes `unavailable` with no fields, a field they can no longer
 * read keeps only its label, as `denied`, and a related record they can no longer read shows as
 * its id. Other parts pass through. Reads each record once
 * per request, with the viewer's access.
 */
export async function viewableParts(req: PayloadRequest, parts: unknown[]): Promise<unknown[]> {
  const changes = parts.flatMap((part) =>
    isRecord(part) && part.type === TOOL_CHANGE_PART && isChangeData(part.data) ? [part.data] : [],
  );

  if (!changes.length) return parts;

  const readers = new Map(
    [...groupBy(changes, (data) => data.collection)].map(([collection, list]) => [
      collection,
      readCurrent(
        req,
        collection,
        list.map(({ id }) => id),
      ),
    ]),
  );

  return Promise.all(
    parts.map(async (part) => {
      if (!isRecord(part) || part.type !== TOOL_CHANGE_PART || !isChangeData(part.data)) {
        return part;
      }

      const current = await readers.get(part.data.collection)!(part.data.id);

      return { ...part, data: await viewable(req, part.data, current) };
    }),
  );
}
