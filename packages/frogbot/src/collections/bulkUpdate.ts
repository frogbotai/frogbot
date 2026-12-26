import type {
  CollectionAfterOperationHook,
  CollectionBeforeOperationHook,
  SanitizedCollectionConfig,
} from 'payload';
import { combineQueries, executeAccess, findOperation, QueryError, updateOperation } from 'payload';

import type { BulkResult, DocID } from './config/types.js';

/**
 * The most documents a bulk update reads before it writes them back. Payload writes each document whole, so anything saved
 * to one in between is overwritten. A small batch keeps that time about as short as for a single save.
 */
export const BULK_UPDATE_BATCH_SIZE = 25;

type UpdateArgs = Parameters<typeof updateOperation>[0];

type FindIDsProps = { args: UpdateArgs; limit?: number };

const noOperationHooks = { beforeOperation: [], afterOperation: [] };

const remaining = new WeakMap<object, { args: UpdateArgs; ids: DocID[] }>();

/**
 * Makes a collection's bulk updates read each batch of {@link BULK_UPDATE_BATCH_SIZE} documents just before writing it.
 *
 * It adds the last `beforeOperation` hook, which narrows Payload's own update to the first batch, and the first
 * `afterOperation` hook, which updates the rest. So the app's operation hooks run once, with the whole `args` and result,
 * and every batch shares Payload's transaction. A document that stops matching before its batch starts is left alone.
 *
 * Payload updates everything at once, as it would without this, when batches can't give the same result: upload collections
 * (it deletes the uploaded file and cleans `data` before hooks), every locale published at once (it settles `_status` around
 * the hooks), and databases that commit each document alone.
 */
export function batchBulkUpdates(collection: SanitizedCollectionConfig): void {
  if (collection.upload) return;

  collection.hooks = {
    ...collection.hooks,
    beforeOperation: [...(collection.hooks.beforeOperation ?? []), startBatches],
    afterOperation: [finishBatches, ...(collection.hooks.afterOperation ?? [])],
  };
}

const startBatches: CollectionBeforeOperationHook = async ({ args, operation }) => {
  if (operation !== 'update' || ('id' in args && args.id)) return args;

  const fitsOneBatch = args.limit && args.limit <= BULK_UPDATE_BATCH_SIZE;

  if (!args.where || fitsOneBatch || !canBatch(args)) return args;

  const ids = await findIDsToBatch(args);

  if (ids.length <= BULK_UPDATE_BATCH_SIZE) return args;

  const first = batchArgs(args, ids.slice(0, BULK_UPDATE_BATCH_SIZE));

  remaining.set(first, { args, ids: ids.slice(BULK_UPDATE_BATCH_SIZE) });

  return first;
};

const finishBatches: CollectionAfterOperationHook = async ({ args: first, result }) => {
  const rest = remaining.get(first);

  if (!rest) return result;

  const { args, ids } = rest;
  const { docs, errors } = result as BulkResult<unknown>;
  const { config } = args.collection;
  const collection = {
    ...args.collection,
    config: {
      ...config,
      disableBulkEdit: false,
      hooks: { ...config.hooks, ...noOperationHooks },
    },
  };

  for (let start = 0; start < ids.length; start += BULK_UPDATE_BATCH_SIZE) {
    const batch = await updateOperation({
      ...batchArgs(args, ids.slice(start, start + BULK_UPDATE_BATCH_SIZE)),
      collection,
    });

    docs.push(...batch.docs);
    errors.push(...batch.errors);
  }

  Object.assign(first, { where: args.where, limit: args.limit });

  return result;
};

const batchArgs = (args: UpdateArgs, ids: DocID[]): UpdateArgs => ({
  ...args,
  limit: undefined,
  where: { and: [args.where, { id: { in: ids } }] },
});

function canBatch({ collection, publishAllLocales, req, unpublishAllLocales }: UpdateArgs) {
  const { drafts } = collection.config.versions || {};
  const localizeStatus = typeof drafts === 'object' && drafts.localizeStatus;
  const everyLocale = publishAllLocales || unpublishAllLocales || req.locale === 'all';

  return !req.payload.db.bulkOperationsSingleTransaction && !(localizeStatus && everyLocale);
}

async function findIDsToBatch(args: UpdateArgs): Promise<DocID[]> {
  try {
    const some = await findIDs({ args, limit: BULK_UPDATE_BATCH_SIZE + 1 });

    if (some.length <= BULK_UPDATE_BATCH_SIZE) return some;
  } catch (error) {
    if (error instanceof QueryError) return [];

    throw error;
  }

  return findIDs({ args: { ...args, where: await withAccess(args) }, limit: args.limit });
}

async function findIDs({ args, limit }: FindIDsProps): Promise<DocID[]> {
  const { collection, draft, req, sort, trash, where } = args;

  const { docs } = await findOperation({
    collection: {
      ...collection,
      config: {
        ...collection.config,
        fields: [],
        hooks: { ...collection.config.hooks, ...noOperationHooks, beforeRead: [], afterRead: [] },
        select: undefined,
      },
    },
    depth: 0,
    draft: Boolean(draft || movesToTrash(args)),
    joins: false,
    limit,
    overrideAccess: true,
    pagination: false,
    req,
    select: {},
    sort,
    trash,
    where,
  });

  return docs.map(({ id }) => id);
}

const movesToTrash = ({ collection, data }: UpdateArgs) =>
  Boolean(collection.config.trash && (data as { deletedAt?: unknown } | undefined)?.deletedAt);

async function withAccess(args: UpdateArgs) {
  const { collection, data, overrideAccess, req, where } = args;

  if (overrideAccess) return where;

  const { slug, access } = collection.config;
  const allowed = combineQueries(where, await executeAccess({ slug, data, req }, access.update));

  return movesToTrash(args)
    ? combineQueries(allowed, await executeAccess({ slug, data, req }, access.delete))
    : allowed;
}
