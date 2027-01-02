import type { AdminViewServerProps, Column, ListQuery, PaginatedDocs, Where } from 'payload';
import {
  formatAdminURL,
  transformColumnsToPreferences,
  transformColumnsToSearchParams,
} from 'payload/shared';
import type { ReactNode } from 'react';

import {
  getActiveViewSlug,
  getRuntimeViews,
  redirectToLastView,
  type RuntimeCollectionView,
} from './collectionViews.js';
import { CollectionViewShellClient } from './CollectionViewShell.client.js';
import { buildFrameSlots } from './frame.js';
import { redirectRecordParam } from './panel/redirectRecord.js';
import { isQueryError, type StoredViewPreference } from './viewSetup.js';

type CollectionViewShellProps = AdminViewServerProps & {
  children: ReactNode;
  columnState?: Column[];
  data?: PaginatedDocs;
  enableSort?: boolean;
  Footer?: ReactNode;
  manualSortField?: string;
  preference?: StoredViewPreference;
  preferenceKey?: string;
  query?: ListQuery;
  showEmptyState?: boolean;
  totalDocs?: number;
  view: RuntimeCollectionView;
  views: Array<{ label: string; path: string; slug: string; type: string }>;
};

/**
 * Board, calendar and custom views in the shared frame, with Payload's list query around them. The
 * list query writes `columns` and `queryByGroup` to the address as JSON, so `columns` is parsed here
 * and `queryByGroup`, which only the list uses, is left out: passed on as strings they would be
 * quoted again on every render.
 */
export async function CollectionViewShell(props: CollectionViewShellProps) {
  const { children, clientConfig, collectionConfig, collectionSlug, importMap, initPageResult } =
    props;

  if (!collectionConfig || !collectionSlug) return null;

  const { req } = initPageResult;
  const {
    columns: rawColumns,
    queryByGroup: _queryByGroup,
    ...rest
  }: ListQuery = props.query ?? req.query ?? {};

  const columns = transformColumnsToPreferences(rawColumns);
  const query = columns ? { ...rest, columns: transformColumnsToSearchParams(columns) } : rest;
  const view = props.view;

  redirectRecordParam({
    collectionConfig,
    collections: req.payload.config.collections,
    record: query.record,
    redirect: (path) =>
      props.server.redirect(formatAdminURL({ adminRoute: clientConfig.routes.admin, path })),
  });

  if (getActiveViewSlug(props) === undefined) {
    await redirectToLastView({ collectionSlug, req, server: props.server, views: props.views });
  }

  const permissions = initPageResult.permissions.collections?.[collectionSlug];
  const where = [view.filter, query.where].filter((value): value is Where => Boolean(value));

  const totalDocs =
    props.totalDocs ??
    (props.showEmptyState === false
      ? 1
      : await req.payload
          .count({
            collection: collectionSlug,
            overrideAccess: false,
            req,
            ...(where.length ? { where: where.length === 1 ? where[0] : { and: where } } : {}),
          })
          .then(
            (result) => result.totalDocs,
            (error: unknown) => {
              if (isQueryError(error)) return 0;
              throw error;
            },
          ));

  const slots = buildFrameSlots({
    activeSlug: view.slug,
    adminRoute: clientConfig.routes.admin,
    collectionConfig,
    hasCreatePermission: !view.hideCreate && Boolean(permissions?.create),
    hasDeletePermission: Boolean(permissions?.delete),
    i18n: req.i18n,
    importMap,
    runtime: getRuntimeViews(props),
    serverProps: props,
    view,
    views: props.views,
  });

  return (
    <CollectionViewShellClient
      {...slots}
      collectionSlug={collectionSlug}
      columnState={props.columnState}
      data={props.data}
      enableSort={props.enableSort}
      hasCreatePermission={!view.hideCreate && Boolean(permissions?.create)}
      hasDeletePermission={Boolean(permissions?.delete)}
      isEmpty={totalDocs === 0}
      Footer={props.Footer}
      manualSortField={props.manualSortField}
      preference={props.preference}
      preferenceKey={props.preferenceKey}
      query={query}
      type={view.type}
    >
      {children}
    </CollectionViewShellClient>
  );
}
