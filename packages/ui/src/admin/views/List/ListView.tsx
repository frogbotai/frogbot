import { getTranslation } from '@payloadcms/translations';
import { getClientConfig } from '@payloadcms/ui/utilities/getClientConfig';
import { LIST_DEFAULT_LIMIT } from 'frogbot';
import type {
  AdminViewServerProps,
  ListViewServerProps,
  PayloadRequest,
  SanitizedCollectionConfig,
} from 'payload';
import { formatAdminURL, transformColumnsToPreferences } from 'payload/shared';

import { getOptionColors } from '../../fields/optionColor.js';
import { getPath } from '../cells.js';
import { createViewRequest, getRuntimeViews, resolveCollectionViews } from '../collectionViews.js';
import { deleteAccess } from '../deleteAccess.js';
import { resolveFieldAtPath } from '../fieldPath.js';
import { buildFrameSlots } from '../frame.js';
import { selectPath } from '../groups/resolve.js';
import { redirectRecordParam } from '../panel/redirectRecord.js';
import { getUseAsDone, isRecordDone } from '../records/state.js';
import { fingerprint } from '../viewBase.js';
import { clearStoredLimit, isDefaultLimit } from '../viewSetup.js';
import { getEditableColumns } from './cellEdit/editable.js';
import { findEditableCells, isUnconditional, readCellValues } from './cellEdit/editableCells.js';
import { DefaultListView } from './DefaultListView.client.js';
import { resolveEmptyGroupColumns } from './emptyGroupColumns.js';
import { type ListEmpty, resolveListEmpty } from './listEmpty.js';
import { ListFrameClient } from './ListFrame.client.js';
import { type ListRuntimeView, resolveListState } from './listState.js';
import { isCollectionRoot, isDrawer, renderFirstView, renderListRoute } from './rootView.js';
import { withRowIds } from './rowIds.js';
import { titleLinks } from './titleLink.js';

type Row = Record<string, unknown>;

async function findDoneIds({
  collectionSlug,
  docs,
  req,
  trash,
  useAsDone,
}: {
  collectionSlug: string;
  docs: Row[];
  req: PayloadRequest;
  trash: boolean;
  useAsDone: string | undefined;
}): Promise<string[] | undefined> {
  if (!useAsDone) return undefined;

  const unread = docs.filter((doc) => getPath(doc, useAsDone) === undefined).map((doc) => doc.id);
  const read = unread.length
    ? await req.payload.find({
        collection: collectionSlug,
        depth: 0,
        limit: unread.length,
        overrideAccess: false,
        pagination: false,
        req,
        select: selectPath(useAsDone),
        trash,
        where: { id: { in: unread } },
      })
    : { docs: [] };

  const doneElsewhere = new Set(
    (read.docs as Row[]).filter((doc) => isRecordDone(doc, useAsDone)).map((doc) => doc.id),
  );

  return docs
    .filter((doc) => isRecordDone(doc, useAsDone) || doneElsewhere.has(doc.id))
    .map((doc) => String(doc.id));
}

function findRowColors({
  collectionConfig,
  color,
  rows,
}: {
  collectionConfig: SanitizedCollectionConfig;
  color: string | undefined;
  rows: Row[];
}): Record<string, string> | undefined {
  const field = color ? resolveFieldAtPath(collectionConfig.fields, color)?.field : undefined;
  const colors = field ? getOptionColors(field) : undefined;

  if (!color || !colors) return undefined;

  return Object.fromEntries(
    rows.flatMap((row) => {
      const value: unknown = getPath(row, color);
      const key = String(Array.isArray(value) ? value[0] : value);

      return Object.hasOwn(colors, key) ? [[String(row.id), colors[key]]] : [];
    }),
  );
}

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
  const slug = (params?.segments as string[] | undefined)?.at(-1);
  const lists = runtime.filter((item): item is ListRuntimeView => item.type === 'list');
  const view =
    lists.find((item) => item.slug === slug) ?? lists.find((item) => !item.group) ?? lists[0];

  const isList = clientProps.viewType === 'list' && view !== undefined;
  if (isList && view.hideCreate) clientProps.hasCreatePermission = false;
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
        navigationLabel,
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

  const rowColors = isList
    ? findRowColors({ collectionConfig, color: view.color, rows })
    : undefined;

  const useAsDone = getUseAsDone(collectionConfig);

  const trash = clientProps.viewType === 'trash';
  const doneIds = await findDoneIds({ collectionSlug, docs: rows, req, trash, useAsDone });
  const doneCells =
    doneIds && useAsDone && !trash
      ? await findEditableCells({ collectionConfig, columns: [useAsDone], docs: rows, req })
      : undefined;

  const doneEditable =
    doneCells &&
    Object.entries(doneCells)
      .filter(([, paths]) => paths.length)
      .map(([id]) => id);

  const editableColumns = isList
    ? getEditableColumns({
        columns: (clientProps.columnState ?? [])
          .filter(({ active }) => active)
          .map(({ accessor }) => accessor),
        editable: view.editable,
        fields: collectionConfig.fields,
        permissions: permissions?.collections?.[collectionSlug],
      })
    : [];

  const editableCells = await findEditableCells({
    collectionConfig,
    columns: editableColumns,
    docs: rows,
    req,
  });

  return (
    <ListFrameClient
      {...slots}
      AfterList={clientProps.AfterList}
      AfterListTable={clientProps.AfterListTable}
      BeforeList={clientProps.BeforeList}
      BeforeListTable={clientProps.BeforeListTable}
      cellValues={readCellValues({
        columns: editableColumns.filter((path) => isUnconditional(collectionConfig.fields, path)),
        docs: rows,
      })}
      Description={clientProps.Description ?? slots.Description}
      doneEditable={doneEditable}
      doneIds={doneIds}
      droppedFilter={list?.droppedFilter}
      empty={empty}
      grid={list?.grid}
      inlineAdd={list?.inlineAdd}
      editableCells={editableCells}
      editableColumns={editableColumns}
      isEmpty={isEmpty}
      loadError={list?.loadError}
      ownContent={list?.ownContent}
      listMenuItems={clientProps.listMenuItems}
      listProps={{
        ...clientProps,
        Table:
          grouped?.Table ??
          withRowIds(clientProps.Table, {
            navigationLabel,
            title: titleLinks({ collectionConfig, req, viewType: clientProps.viewType }),
          }),
      }}
      pagedGroups={grouped?.pagedGroups}
      adjusted={list?.adjusted}
      rowColors={rowColors}
      summary={
        list && {
          ...list.summary,
          page: (data as { page?: number } | undefined)?.page,
          version: fingerprint({
            counts: grouped?.counts,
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
