import { getColumns, renderTable } from '@payloadcms/ui/rsc';
import type {
  ClientConfig,
  Column,
  ColumnPreference,
  PayloadRequest,
  SanitizedCollectionConfig,
  SanitizedPermissions,
} from 'payload';

/**
 * The columns of a grouped list with no rows. Payload reads a grouped list's columns off its first
 * group's table, so without a group it returns none, and the `Display` menu has nothing to list.
 */
export function resolveEmptyGroupColumns({
  clientConfig,
  collectionConfig,
  columns,
  permissions,
  req,
}: {
  clientConfig: ClientConfig;
  collectionConfig: SanitizedCollectionConfig;
  /** The columns the user or a preset chose; without them the collection's default columns show. */
  columns?: ColumnPreference[];
  permissions?: SanitizedPermissions;
  req: PayloadRequest;
}): Column[] {
  const { slug } = collectionConfig;
  const clientCollectionConfig = clientConfig.collections.find((item) => item.slug === slug);

  return renderTable({
    clientCollectionConfig,
    collectionConfig,
    columns: getColumns({
      clientConfig,
      collectionConfig: clientCollectionConfig,
      collectionSlug: slug,
      columns: columns ?? [],
      i18n: req.i18n,
      permissions,
    }),
    enableRowSelections: false,
    fieldPermissions: permissions?.collections?.[slug]?.fields,
    i18n: req.i18n,
    orderableFieldName: '',
    payload: req.payload,
    req,
    useAsTitle: collectionConfig.admin.useAsTitle,
  }).columnState;
}
