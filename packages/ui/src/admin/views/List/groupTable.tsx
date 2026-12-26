import { getTranslation } from '@payloadcms/translations';
import { renderTable } from '@payloadcms/ui/rsc';
import type {
  ClientCollectionConfig,
  ColumnPreference,
  PaginatedDocs,
  PayloadRequest,
  SanitizedCollectionConfig,
  SanitizedFieldsPermissions,
  ViewTypes,
  Where,
} from 'payload';
import { isValidElement, type ReactNode } from 'react';

import type { ListGroup } from './groupRows.js';
import { withRowIds } from './rowIds.js';
import { titleLinks } from './titleLink.js';

function findTable(node: ReactNode): ReactNode {
  if (!isValidElement<{ children?: ReactNode; columns?: unknown; data?: unknown }>(node)) {
    return undefined;
  }

  if (Array.isArray(node.props.columns) && Array.isArray(node.props.data)) return node;

  const children = Array.isArray(node.props.children) ? node.props.children : [node.props.children];

  for (const child of children) {
    const table = findTable(child as ReactNode);
    if (table) return table;
  }

  return undefined;
}

/** One page of the list's rows, or of one group's: the latest drafts this person can read. */
export function findListRows({
  collectionSlug,
  req,
  ...query
}: {
  collectionSlug: string;
  limit: number;
  /** False skips the count, for rows counted already: `totalDocs` is then the rows found. */
  pagination?: boolean;
  req: PayloadRequest;
  sort?: string;
  where: Where;
}): Promise<PaginatedDocs> {
  return req.payload.find({
    collection: collectionSlug,
    depth: 0,
    draft: true,
    fallbackLocale: false,
    includeLockStatus: true,
    locale: req.locale,
    overrideAccess: false,
    page: 1,
    req,
    user: req.user,
    ...query,
  });
}

export type GroupTableProps = {
  clientCollectionConfig: ClientCollectionConfig;
  collectionConfig: SanitizedCollectionConfig;
  columns: ColumnPreference[];
  enableRowSelections: boolean;
  fieldPermissions?: SanitizedFieldsPermissions;
  /** Without it, the table shows its headers alone. */
  data?: PaginatedDocs;
  group: ListGroup;
  groupBy: string;
  req: PayloadRequest;
  viewType?: ViewTypes;
};

/**
 * One group's rows in Payload's table, with its keyboard grid as in Payload's own list for
 * collections that aren't orderable.
 */
export function renderGroupTable({
  clientCollectionConfig,
  collectionConfig,
  columns,
  data,
  enableRowSelections,
  fieldPermissions,
  group,
  groupBy,
  req,
  viewType,
}: GroupTableProps): ReactNode {
  const table = findTable(
    renderTable({
      clientCollectionConfig,
      collectionConfig,
      columns,
      data,
      enableRowSelections,
      fieldPermissions,
      groupByFieldPath: groupBy.replace(/^-/, ''),
      groupByValue: group.key,
      heading: group.label,
      i18n: req.i18n,
      key: `table-${group.key}`,
      orderableFieldName: '',
      payload: req.payload,
      query: { groupBy },
      req,
      useAsTitle: collectionConfig.admin.useAsTitle,
      viewType,
    }).Table,
  );

  return withRowIds(table, {
    navigationLabel: collectionConfig.orderable
      ? undefined
      : getTranslation(collectionConfig.labels.plural, req.i18n),
    title: titleLinks({ collectionConfig, req, viewType }),
  });
}
