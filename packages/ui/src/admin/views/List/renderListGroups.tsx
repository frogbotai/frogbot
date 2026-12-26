import { getClientConfig } from '@payloadcms/ui/utilities/getClientConfig';
import { LIST_DEFAULT_LIMIT } from 'frogbot';
import { canAccessAdmin, type ServerFunction, type Where } from 'payload';

import { getRuntimeViews } from '../collectionViews.js';
import { buildGroupWhere } from '../groups/keys.js';
import { resolveGroupField } from '../groups/resolve.js';
import type { GroupRows, RenderListGroupsArgs } from './groupRows.js';
import { findListRows, renderGroupTable } from './groupTable.js';
import type { ListRuntimeView } from './listState.js';
import { readRowProps } from './rowProps.js';

/**
 * Renders the rows of a grouped list's groups by group key, for the groups the page showed without
 * them. It reads with the person's own access, the same as the page and the REST API do, so a
 * query sent from the browser finds nothing more than they can already read. Rows per group and
 * groups per request stop at the largest page size the list offers.
 */
export const renderListGroupsHandler: ServerFunction<
  RenderListGroupsArgs,
  Promise<Record<string, GroupRows>>
> = async ({
  collectionSlug,
  columns,
  enableRowSelections,
  groupBy,
  groups,
  limit,
  permissions,
  req,
  sort,
  viewType,
  where,
}) => {
  const collectionConfig = req.payload.collections[collectionSlug]?.config;
  const path = groupBy.replace(/^-/, '');

  if (!req.user) throw new Error('Unauthorized');

  await canAccessAdmin({ req });

  if (!collectionConfig || !resolveGroupField(collectionConfig.fields, path)) {
    throw new Error(`The list of "${collectionSlug}" can't be grouped by "${path}".`);
  }

  const { i18n, payload, user } = req;
  const { defaultLimit = 0, limits = [] } = collectionConfig.admin.pagination ?? {};
  const maxLimit = Math.max(LIST_DEFAULT_LIMIT, defaultLimit, ...limits);
  const view = getRuntimeViews({ collectionConfig }).find(
    (item): item is ListRuntimeView => item.type === 'list',
  );

  const clientCollectionConfig = getClientConfig({
    config: payload.config,
    i18n,
    importMap: payload.importMap,
    user,
  }).collections.find(({ slug }) => slug === collectionSlug)!;

  const rendered = await Promise.all(
    groups.slice(0, maxLimit).map(async (group): Promise<[string, GroupRows]> => {
      const data = await findListRows({
        collectionSlug,
        limit: limit > 0 ? Math.min(limit, maxLimit) : maxLimit,
        req,
        sort,
        where: buildGroupWhere(where, path, group.value) as Where,
      });

      const { rowProps } = await readRowProps({
        collectionConfig,
        columns: columns.filter(({ active }) => active).map(({ accessor }) => accessor),
        docs: data.docs as Record<string, unknown>[],
        permissions,
        req,
        view,
      });

      const Table = renderGroupTable({
        clientCollectionConfig,
        collectionConfig,
        columns,
        data,
        enableRowSelections,
        fieldPermissions: permissions?.collections?.[collectionSlug]?.fields,
        group,
        groupBy,
        req,
        viewType,
      });

      return [group.key, { data, rowProps, Table }];
    }),
  );

  return Object.fromEntries(rendered);
};
