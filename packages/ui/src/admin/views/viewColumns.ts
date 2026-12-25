import { getColumns, renderTable } from '@payloadcms/ui/rsc';
import type { AdminViewServerProps, ListQuery, SanitizedCollectionConfig } from 'payload';

import { resolveViewColumnPreferences } from './preferences.js';

/**
 * The columns a board, calendar, gallery or timeline shows as card fields: the query's, else the
 * view's `defaultFields`, else the title. `columnState` is the same columns with their cells, for
 * the toolbar and the cards.
 */
export function buildViewColumns({
  clientConfig,
  collectionConfig,
  defaultFields,
  initPageResult,
  query,
}: Pick<AdminViewServerProps, 'clientConfig' | 'initPageResult'> & {
  collectionConfig: SanitizedCollectionConfig;
  defaultFields?: string[];
  query: ListQuery;
}) {
  const { permissions, req } = initPageResult;
  const { slug } = collectionConfig;
  const { useAsTitle } = collectionConfig.admin;
  const clientCollectionConfig = clientConfig.collections.find(
    (collection) => collection.slug === slug,
  );

  const columns = getColumns({
    clientConfig,
    collectionConfig: clientCollectionConfig,
    collectionSlug: slug,
    columns: resolveViewColumnPreferences({
      defaultFields,
      queryColumns: query.columns,
      useAsTitle,
    }),
    i18n: req.i18n,
    permissions,
  });

  const { columnState } = renderTable({
    clientCollectionConfig,
    collectionConfig,
    columns,
    enableRowSelections: false,
    fieldPermissions: permissions.collections?.[slug]?.fields,
    i18n: req.i18n,
    orderableFieldName: '',
    payload: req.payload,
    req,
    useAsTitle,
  });

  return { columns, columnState };
}
