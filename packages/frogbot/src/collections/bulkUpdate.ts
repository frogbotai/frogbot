import type {
  Access,
  CollectionAfterOperationHook,
  CollectionBeforeOperationHook,
  SanitizedCollectionConfig,
} from 'payload';
import { combineQueries, executeAccess, findOperation, updateOperation } from 'payload';

import type { BulkResult, DocID } from './config/types.js';

/**
 * The most documents a bulk update reads before it writes them back. Payload writes each document whole, so anything saved
 * to one in between is overwritten. A small batch keeps that time about as short as for a single save.
 */
export const BULK_UPDATE_BATCH_SIZE = 25;

type UpdateArgs = Parameters<typeof updateOperation>[0];

type BulkEdit = { args: UpdateArgs; ids: DocID[] };

const noOperationHooks = { beforeOperation: [], afterOperation: [] };

const edits = new WeakMap<object, BulkEdit>();

/**
 * Makes a collection's bulk updates read each batch of {@link BULK_UPDATE_BATCH_SIZE} documents just before writing it.
 *
 * It adds the last `beforeOperation` hook, which narrows Payload's own update to the first batch, and the first
 * `afterOperation` hook, which updates the rest. So the app's operation hooks run once, with the same whole `args` and the
 * whole result, and every batch shares Payload's transaction.
 *
 * As in Payload, `where`, `sort`, `limit` and collection access are settled once, before the first write. Batches only name
 * ids, so nothing the edit itself changes can drop a later document. A document deleted before its batch is skipped.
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

  const edit = { args: { ...args }, ids: await findIDs(args) };

  edits.set(args, edit);

  return Object.assign(args, batchArgs(edit, 0));
};

const finishBatches: CollectionAfterOperationHook = async ({ args: running, result }) => {
  const edit = edits.get(running);

  if (!edit) return result;

  edits.delete(running);

  const { args, ids } = edit;
  const { collection, limit, sort, where } = args;
  const { docs, errors } = result as BulkResult<{ id: DocID }>;

  Object.assign(running, { collection, limit, sort, where });

  for (let start = BULK_UPDATE_BATCH_SIZE; start < ids.length; start += BULK_UPDATE_BATCH_SIZE) {
    const batch = batchArgs(edit, start);
    const { config } = batch.collection;
    const hooks = { ...config.hooks, ...noOperationHooks };

    const saved = await updateOperation({
      ...batch,
      collection: { ...collection, config: { ...config, hooks } },
    });

    docs.push(...saved.docs);
    errors.push(...saved.errors);
  }

  const positions = new Map(ids.map((id, position) => [id, position]));
  const positionOf = ({ id }: { id: DocID }) => positions.get(id) ?? ids.length;

  docs.sort((a, b) => positionOf(a) - positionOf(b));

  return result;
};

function batchArgs({ args, ids }: BulkEdit, start: number): UpdateArgs {
  const { config } = args.collection;
  const { access } = config;

  const settled =
    (check: Access): Access =>
    (request) =>
      (request.data && request.data === args.data) || check(request);

  return {
    ...args,
    collection: {
      ...args.collection,
      config: {
        ...config,
        access: { ...access, update: settled(access.update), delete: settled(access.delete) },
        disableBulkEdit: false,
      },
    },
    limit: undefined,
    sort: 'id',
    where: { id: { in: ids.slice(start, start + BULK_UPDATE_BATCH_SIZE) } },
  };
}

function canBatch({ collection, publishAllLocales, req, unpublishAllLocales }: UpdateArgs) {
  const { drafts } = collection.config.versions || {};
  const localizeStatus = typeof drafts === 'object' && drafts.localizeStatus;
  const everyLocale = publishAllLocales || unpublishAllLocales || req.locale === 'all';

  return !req.payload.db.bulkOperationsSingleTransaction && !(localizeStatus && everyLocale);
}

async function findIDs(args: UpdateArgs): Promise<DocID[]> {
  const { collection, draft, limit, overrideAccess, req, sort, trash, where } = args;
  const { config } = collection;

  const { docs } = await findOperation({
    collection: {
      ...collection,
      config: {
        ...config,
        access: { ...config.access, read: () => accessOf(args) },
        fields: [],
        hooks: { ...config.hooks, ...noOperationHooks, beforeRead: [], afterRead: [] },
        select: undefined,
      },
    },
    depth: 0,
    draft: Boolean(draft || movesToTrash(args)),
    joins: false,
    limit,
    overrideAccess,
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
  Boolean(
    collection.config.trash &&
    ((data as { deletedAt?: unknown } | undefined)?.deletedAt ?? null) !== null,
  );

async function accessOf(args: UpdateArgs) {
  const { collection, data, req } = args;
  const { slug, access } = collection.config;
  const updatable = await executeAccess({ slug, data, req }, access.update);

  if (!movesToTrash(args)) return updatable;

  const deletable = await executeAccess({ slug, data, req }, access.delete);

  return typeof updatable === 'object' ? combineQueries(updatable, deletable) : deletable;
}
