import { getTranslation } from '@payloadcms/translations';
import { getClientConfig } from '@payloadcms/ui/utilities/getClientConfig';
import { LIST_DEFAULT_LIMIT } from 'frogbot';
import type { AdminViewServerProps, ListViewServerProps } from 'payload';
import { formatAdminURL, transformColumnsToPreferences } from 'payload/shared';

import { createViewRequest, getRuntimeViews, resolveCollectionViews } from '../collectionViews.js';
import { deleteAccess } from '../deleteAccess.js';
import { buildFrameSlots } from '../frame.js';
import { redirectRecordParam } from '../panel/redirectRecord.js';
import { fingerprint } from '../viewBase.js';
import { clearStoredLimit, isDefaultLimit } from '../viewSetup.js';
import { DefaultListView } from './DefaultListView.client.js';
import { resolveEmptyGroupColumns } from './emptyGroupColumns.js';
import { type ListEmpty, resolveListEmpty } from './listEmpty.js';
import { ListFrameClient } from './ListFrame.client.js';
import { type ListRuntimeView, resolveListState } from './listState.js';
import { isCollectionRoot, isDrawer, renderFirstView, renderListRoute } from './rootView.js';
import { withRowIds } from './rowIds.js';
import { readRowProps } from './rowProps.js';
import { titleLinks } from './titleLink.js';

type Row = Record<string, unknown>;

/**
 * The list view Payload renders. On the collection's own page it renders in FrogBot's shared view
 * frame with Payload's table, selection and page controls as its body. A relationship drawer and
 * the hierarchy view stay Payload's own list. At the collection root it renders the first view,
 * whatever its type, and a list that isn't first renders here on its own route.
 */
export async function ListView(props: ListViewServerProps | AdminViewServerProps) {
  if ('initPageResult' in props) return renderListRoute(props);

  const inDrawer = await isDrawer(props);
  const first = getRuntimeViews(props)[0];
  if (
    !inDrawer &&
    isCollectionRoot(props.params) &&
    props.viewType !== 'hierarchy' &&
    first &&
    first.type !== 'list'
  ) {
    return renderFirstView(first.type, props);
  }

  return renderList(props, inDrawer);
}

async function renderList(props: ListViewServerProps, inDrawer: boolean) {
  const {
    collectionConfig,
    data,
    i18n,
    limit,
    listSearchableFields,
    locale,
    params,
    payload,
    permissions,
    searchParams,
    server,
    user,
    ...payloadProps
  } = props;

  const access = deleteAccess({ ...payloadProps, trash: collectionConfig.trash });
  const clientProps = {
    ...payloadProps,
    hasDeletePermission: access.hasDeletePermission,
    hasTrashPermission: access.hasTrashPermission,
  };

  const isPage = Array.isArray((params as { segments?: unknown } | undefined)?.segments);
  if (!isPage || clientProps.viewType === 'hierarchy') return <DefaultListView {...clientProps} />;

  const collectionSlug = collectionConfig.slug;
  const req = await createViewRequest({ i18n, payload, searchParams, user });
  const { views } = await resolveCollectionViews({ collectionConfig, req });
  const runtime = getRuntimeViews({ collectionConfig });
  const view = runtime.find((item): item is ListRuntimeView => item.type === 'list');
  const isList = clientProps.viewType === 'list' && view !== undefined;
  const navigationLabel = collectionConfig.orderable
    ? undefined
    : getTranslation(collectionConfig.labels.plural, i18n);

  redirectRecordParam({
    collectionConfig,
    collections: payload.config.collections,
    record: req.query?.record,
    redirect: (path) =>
      server.redirect(formatAdminURL({ adminRoute: payload.config.routes.admin, path })),
  });

  const query = req.query ?? {};
  const defaultLimit = collectionConfig.admin.pagination?.defaultLimit ?? LIST_DEFAULT_LIMIT;

  if (clientProps.groupedData && !clientProps.columnState) {
    clientProps.columnState = resolveEmptyGroupColumns({
      clientConfig: getClientConfig({
        config: payload.config,
        i18n,
        importMap: payload.importMap,
        user: user ?? null,
      }),
      collectionConfig,
      columns:
        transformColumnsToPreferences(query.columns as string | string[] | undefined) ??
        clientProps.queryPreset?.columns ??
        props.listPreferences?.columns,
      permissions,
      req,
    });
  }

  if (isDefaultLimit(query.limit, defaultLimit)) {
    await clearStoredLimit(req, `collection-${collectionSlug}`);
  }

  const list = isList
    ? await resolveListState({
        access,
        inDrawer,
        props: { ...props, columnState: clientProps.columnState },
        req,
        view,
        views,
      })
    : undefined;

  const grouped = list?.grouped;
  const docs = (data as { docs?: Row[] } | undefined)?.docs ?? [];
  const isEmpty = grouped
    ? grouped.totalDocs === 0
    : docs.length === 0 && !clientProps.groupedData?.length;

  const empty: ListEmpty | undefined =
    list && isEmpty && !list.loadError
      ? await resolveListEmpty({ collectionConfig, query, req, viewFilter: view?.filter })
      : undefined;

  const slots = buildFrameSlots({
    activeSlug: view?.slug,
    adminRoute: payload.config.routes.admin,
    collectionConfig,
    hasCreatePermission: clientProps.hasCreatePermission,
    hasDeletePermission: clientProps.hasDeletePermission,
    i18n,
    importMap: payload.importMap,
    runtime,
    serverProps: {
      collectionConfig,
      data,
      i18n,
      limit,
      listPreferences: props.listPreferences,
      listSearchableFields,
      locale,
      params,
      payload,
      permissions,
      searchParams,
      server,
      user,
    },
    noResultsProps: empty ? { reason: empty.reason } : undefined,
    skipLayoutSlots: true,
    view,
    views,
    viewType: clientProps.viewType,
  });

  const rows =
    grouped?.docs ?? clientProps.groupedData?.flatMap((group) => group.data.docs as Row[]) ?? docs;

  const { editableColumns, rowProps } = await readRowProps({
    collectionConfig,
    columns: (clientProps.columnState ?? [])
      .filter(({ active }) => active)
      .map(({ accessor }) => accessor),
    docs: rows,
    permissions,
    req,
    trash: clientProps.viewType === 'trash',
    view: isList ? view : undefined,
  });

  return (
    <ListFrameClient
      {...slots}
      {...rowProps}
      AfterList={clientProps.AfterList}
      AfterListTable={clientProps.AfterListTable}
      BeforeList={clientProps.BeforeList}
      BeforeListTable={clientProps.BeforeListTable}
      Description={clientProps.Description ?? slots.Description}
      droppedFilter={list?.droppedFilter}
      empty={empty}
      grid={list?.grid}
      groupsQuery={grouped?.query}
      inlineAdd={list?.inlineAdd}
      editableColumns={editableColumns}
      isEmpty={isEmpty}
      loadError={list?.loadError}
      listMenuItems={clientProps.listMenuItems}
      listProps={{
        ...clientProps,
        groupedData: grouped ? undefined : clientProps.groupedData,
        Table:
          grouped?.Table ??
          withRowIds(clientProps.Table, {
            navigationLabel,
            title: titleLinks({ collectionConfig, req, viewType: clientProps.viewType }),
          }),
      }}
      pagedGroups={grouped?.pagedGroups}
      adjusted={list?.adjusted}
      summary={
        list && {
          ...list.summary,
          page: (data as { page?: number } | undefined)?.page,
          version: fingerprint({
            counts: grouped?.counts,
            lastChange: grouped?.lastChange,
            rows,
            totalDocs:
              grouped?.totalDocs ?? (data as { totalDocs?: number } | undefined)?.totalDocs,
          }),
        }
      }
      viewSlug={view?.slug}
    />
  );
}
