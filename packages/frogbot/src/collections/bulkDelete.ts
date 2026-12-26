import type { Payload } from 'payload';

import type { FrogBotLocalAPI } from '../localAPI.js';
import { toFrogBotLocalAPI, toPayloadRequest } from '../seams/request.js';
import { runInPages } from './bulkPages.js';
import type { BulkResult, DeleteManyArgs } from './config/types.js';

/** The most documents one Payload bulk delete gets, since it puts every id in one `in (…)` list per query. */
export const BULK_DELETE_PAGE_SIZE = 500;

type Delete = FrogBotLocalAPI['delete'];

/**
 * Payload's `delete`, with a where-keyed delete split into pages of matched ids so one call works for any number of matches.
 *
 * Limits above {@link BULK_DELETE_PAGE_SIZE} matches:
 * - Each page is its own Payload delete, so `beforeOperation` and `afterOperation` run once per page, each with that page's docs.
 * - Matches are looked up with the caller's `where`, before `beforeOperation` runs. When that lookup fails, as it does for a
 *   hook that rewrites the `where` to a queryable field, the call falls back to one unpaged Payload delete, which works up to
 *   {@link BULK_DELETE_PAGE_SIZE} matches.
 */
export function pagedDelete(payload: Payload): Delete {
  const local = toFrogBotLocalAPI(payload);
  const remove = ((args: Parameters<Delete>[0]) => local.delete(args)) as Delete;
  const removePage = remove as (args: DeleteManyArgs<string>) => Promise<BulkResult<unknown>>;

  return (async (args: Parameters<Delete>[0]) => {
    if ('id' in args) return remove(args);

    return runInPages<DeleteManyArgs<string>>({
      payload,
      args,
      pageSize: BULK_DELETE_PAGE_SIZE,
      findIDs: async ({ req, ...lookup }) => {
        const { docs } = await payload.find({
          collection: lookup.collection,
          where: lookup.where,
          locale: lookup.locale,
          trash: lookup.trash,
          overrideAccess: true,
          req: toPayloadRequest(req),
          depth: 0,
          pagination: false,
          select: {},
        });

        return docs.map(({ id }) => id);
      },
      run: removePage,
    });
  }) as Delete;
}
