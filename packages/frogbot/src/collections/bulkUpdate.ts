import { getTranslation } from '@payloadcms/translations';
import type { Payload } from 'payload';
import { deepCopyObject, parseParams } from 'payload';

import type { Endpoint } from '../endpoints/types.js';
import type { FrogBotLocalAPI } from '../localAPI.js';
import { toFrogBotLocalAPI, toPayloadRequest } from '../seams/request.js';
import { addDataAndFileToRequest, addLocalesToRequestFromData } from '../utilities/request.js';
import { runInPages } from './bulkPages.js';
import type { BulkResult, UpdateManyArgs } from './config/types.js';

/**
 * The most documents one Payload bulk update gets. Payload reads them all, then writes each back whole, so anything saved to
 * one in between is overwritten. A small page keeps that time about as short as for a single save.
 */
export const BULK_UPDATE_PAGE_SIZE = 25;

type Update = FrogBotLocalAPI['update'];

/**
 * Payload's `update`, with a where-keyed update split into pages of matched ids, each read just before it's written.
 *
 * Above {@link BULK_UPDATE_PAGE_SIZE} matches:
 * - Each page is its own Payload update, so `beforeOperation` and `afterOperation` run once per page, each with that page's docs.
 * - A document that stops matching the `where` before its page starts is left alone.
 *
 * An update that carries an upload runs unpaged, because Payload deletes the uploaded file after the first page.
 */
export function pagedUpdate(payload: Payload): Update {
  const local = toFrogBotLocalAPI(payload);
  const update = ((args: Parameters<Update>[0]) => local.update(args)) as Update;
  const updatePage = update as (args: UpdateManyArgs<string>) => Promise<BulkResult<unknown>>;

  return (async (args: Parameters<Update>[0]) => {
    if ('id' in args || 'file' in args || args.filePath) return update(args);

    return runInPages<UpdateManyArgs<string>>({
      payload,
      args,
      pageSize: BULK_UPDATE_PAGE_SIZE,
      findIDs: async ({ req, ...lookup }) => {
        const { docs } = await payload.find({
          collection: lookup.collection,
          where: lookup.where,
          sort: lookup.sort,
          locale: lookup.locale,
          draft: Boolean(lookup.draft || lookup.data.deletedAt),
          trash: lookup.trash,
          overrideAccess: true,
          req: toPayloadRequest(req),
          depth: 0,
          pagination: false,
          select: {},
        });

        return docs.map(({ id }) => id);
      },
      run: (page) => updatePage({ ...page, data: deepCopyObject(page.data) }),
    });
  }) as Update;
}

/** `PATCH /api/<collection>`: Payload's bulk update endpoint, through {@link pagedUpdate}. */
export function buildBulkUpdateEndpoint({ collection }: { collection: string }): Endpoint {
  return {
    method: 'patch',
    path: '/',
    handler: async (req) => {
      await addDataAndFileToRequest(req);
      addLocalesToRequestFromData(req);

      const params = parseParams(req.query);
      const { docs, errors } = (await req.frogbot.update({
        collection,
        data: req.data,
        depth: params.depth,
        draft: params.draft,
        limit: params.limit,
        overrideAccess: false,
        overrideLock: params.overrideLock ?? false,
        populate: params.populate,
        publishAllLocales: params.publishAllLocales,
        select: params.select,
        sort: params.sort,
        trash: params.trash,
        unpublishAllLocales: params.unpublishAllLocales,
        where: params.where,
        ...(req.file && { file: req.file }),
        req,
      } as UpdateManyArgs<string>)) as BulkResult<unknown>;

      const { labels } = req.frogbot.collections[collection].config;
      const total = docs.length + errors.length;
      const label = getTranslation(total === 1 ? labels.singular : labels.plural, req.i18n);

      const result = {
        docs,
        errors: errors.map(
          (error: BulkResult<unknown>['errors'][number] & { isPublic?: boolean }) =>
            error.isPublic ? error : { ...error, message: 'Something went wrong.' },
        ),
        message: errors.length
          ? req.t('error:unableToUpdateCount', { count: errors.length, label, total })
          : req.t('general:updatedCountSuccessfully', { count: docs.length, label }),
      };

      return Response.json(result, { status: errors.length ? 400 : 200 });
    },
  };
}
