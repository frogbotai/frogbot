import { getTranslation } from '@payloadcms/translations';
import { getClientConfig } from '@payloadcms/ui/utilities/getClientConfig';
import { LIST_DEFAULT_LIMIT } from 'frogbot';
import { getSummaryKind, publishesChanges, SUMMARY_OPERATIONS } from 'frogbot/internal';
import type {
  AdminViewServerProps,
  ListViewServerProps,
  PayloadRequest,
  SanitizedCollectionConfig,
  Where,
} from 'payload';
import { combineWhereConstraints, formatAdminURL, mergeListSearchAndWhere } from 'payload/shared';
import * as qs from 'qs-esm';

import { getOptionColors } from '../../fields/optionColor.js';
import { getPath } from '../cells.js';
import {
  createViewRequest,
  getRuntimeViews,
  redirectToLastView,
  resolveCollectionViews,
  type RuntimeCollectionView,
} from '../collectionViews.js';
import { deleteAccess } from '../deleteAccess.js';
import { buildFrameSlots } from '../frame.js';
import { selectPath } from '../groups/resolve.js';
import { redirectRecordParam } from '../panel/redirectRecord.js';
import { getGroupsPreferenceKey, resolveViewColumnPreferences } from '../preferences.js';
import { isRecordDone } from '../records/state.js';
import { fingerprint, viewConfigValues } from '../viewBase.js';
import {
  clearStoredKeys,
  clearStoredLimit,
  isDefaultLimit,
  isFreshQuery,
  readViewPreference,
  resolveViewSetup,
  type ViewSetup,
} from '../viewSetup.js';
import { getEditableColumns } from './cellEdit/editable.js';
import { findEditableCells, isUnconditional, readCellValues } from './cellEdit/editableCells.js';
import { resolveFieldAtPath } from './cellEdit/fieldPath.js';
import { DefaultListView } from './DefaultListView.client.js';
import { defaultColumnWidth, readGridSettings, type WidthField } from './grid/grid.js';
import type { ListGridSettings } from './grid/ListGrid.client.js';
import { type GroupedTable, renderGroupedTable } from './groupedTable.js';
import { type InlineAddSetup, resolveInlineAdd } from './inlineAddFields.js';
import { fieldLabelAt, type ListEmpty, resolveListEmpty } from './listEmpty.js';
import { ListFrameClient, type ListFrameSummary } from './ListFrame.client.js';
import { isCollectionRoot, isDrawer, renderFirstView, renderListRoute } from './rootView.js';
import { withRowIds } from './rowIds.js';
import { readSummaryChoices, type SummaryColumn } from './summary/summary.js';
import { titleLinks } from './titleLink.js';

type Row = Record<string, unknown>;

type ListRuntimeView = Extract<RuntimeCollectionView, { type: 'list' }>;

const PAYLOAD_LIST_KEYS: string[] = ['columns', 'groupBy', 'limit', 'sort'];

const DROPPED_FILTER = 'droppedFilter';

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

async function resolveSummaryProps({
  collectionConfig,
  columns,
  defaults,
  preference,
  preferenceKey,
  query,
  req,
}: {
  collectionConfig: SanitizedCollectionConfig;
  columns: string[];
  defaults: ListFrameSummary['defaults'];
  preference: unknown;
  preferenceKey: string;
  query: Record<string, unknown>;
  req: PayloadRequest;
}): Promise<ListFrameSummary> {
  const summaryColumns: Record<string, SummaryColumn> = {};

  for (const path of columns) {
    const kind = getSummaryKind({ collection: collectionConfig, path, payload: req.payload });

    if (kind) summaryColumns[path] = { kind, operations: SUMMARY_OPERATIONS[kind] };
  }

  const baseFilter = await collectionConfig.admin.baseFilter?.({
    limit:
      Number(query.limit) ||
      (collectionConfig.admin.pagination?.defaultLimit ?? LIST_DEFAULT_LIMIT),
    page: Number(query.page) || 1,
    req,
    sort: typeof query.sort === 'string' ? query.sort : '',
  });

  const where = mergeListSearchAndWhere({
    collectionConfig,
    search: typeof query.search === 'string' ? query.search : '',
    where: combineWhereConstraints([query.where as Where | undefined, baseFilter ?? undefined]),
  });

  return {
    columns: summaryColumns,
    defaults,
    preferenceKey,
    saved: readSummaryChoices(preference),
    where,
  };
}

function columnWidths({
  collectionConfig,
  columns,
}: {
  collectionConfig: SanitizedCollectionConfig;
  columns: string[];
}): Record<string, number> {
  const title = collectionConfig.admin.useAsTitle;

  return Object.fromEntries(
    columns.map((accessor) => [
      accessor,
      defaultColumnWidth(
        resolveFieldAtPath(collectionConfig.fields, accessor)?.field as WidthField | undefined,
        { isTitle: accessor === title },
      ),
    ]),
  );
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

function toKeys(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((key): key is string => typeof key === 'string') : [];
}

function withDefaultGroupBy(stored: ViewSetup, groupBy: string | undefined): ViewSetup {
  return groupBy && stored.groupBy === undefined ? { ...stored, groupBy } : stored;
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
  const viewPath = views.find(({ slug }) => slug === view?.slug)?.path ?? '';
  let summary: ListFrameSummary | undefined;
  let grid: ListGridSettings | undefined;
  let adjusted = false;
  let summaryBase: string | undefined;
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

  let grouped: GroupedTable | undefined;
  let summaryGroupBy: string | undefined;
  let inlineAdd: InlineAddSetup | undefined;
  let droppedFilter: string | undefined;
  let loadError: string | undefined;
  const query = req.query ?? {};
  const defaultLimit = collectionConfig.admin.pagination?.defaultLimit ?? LIST_DEFAULT_LIMIT;

  if (isDefaultLimit(query.limit, defaultLimit)) {
    await clearStoredLimit(req, `collection-${collectionSlug}`);
  }

  if (isList) {
    if (!isCollectionRoot(params)) {
      if (!views.some(({ slug }) => slug === view.slug)) return server.notFound();
    } else if (!inDrawer) {
      await redirectToLastView({ collectionSlug, req, server, views });
    }

    const config = viewConfigValues(view, {
      defaultLimit,
      defaultSort: collectionConfig.defaultSort,
    });

    const setup = await resolveViewSetup({
      checkStoredWhere: query[DROPPED_FILTER] !== undefined,
      clearRefused: false,
      collectionSlug,
      config,
      defaultLimit,
      query,
      req,
      viewSlug: view.slug,
    });

    const saved = qs.stringify(withDefaultGroupBy(setup.saved, view.groupBy));
    const dropped = setup.refusedWhere?.[0];
    const listKeys = setup.dropped?.filter((key) => PAYLOAD_LIST_KEYS.includes(key)) ?? [];
    const outdated =
      !inDrawer &&
      listKeys.length > 0 &&
      (await clearStoredKeys(req, `collection-${collectionSlug}`, listKeys));

    if (!inDrawer && isFreshQuery(query) && (saved || outdated)) {
      const notice = dropped ? qs.stringify({ [DROPPED_FILTER]: 1 }) : '';

      const search = [qs.stringify(query), saved, notice].filter(Boolean).join('&');

      server.redirect(
        `${formatAdminURL({
          adminRoute: payload.config.routes.admin,
          path: `/collections/${collectionSlug}${viewPath}`,
        })}${search ? `?${search}` : ''}`,
      );
    }

    if (dropped) droppedFilter = fieldLabelAt(collectionConfig, dropped, i18n);

    if (setup.queryError !== undefined) {
      loadError = payload.config.debug ? setup.queryError : 'Try again, or reset the view.';
    }

    const addSetup = resolveInlineAdd({
      canCreate: clientProps.hasCreatePermission && clientProps.viewType !== 'trash',
      collectionConfig,
      enabled: view.inlineAdd !== false && !inDrawer,
      permissions: permissions?.collections?.[collectionSlug],
      user,
      where: combineWhereConstraints([query.where as Where | undefined, clientProps.baseFilter]),
    });

    const groupBy =
      typeof query.groupBy === 'string'
        ? query.groupBy
        : (clientProps.queryPreset?.groupBy ?? props.listPreferences?.groupBy);

    if (groupBy && loadError === undefined) {
      const groupsKey = getGroupsPreferenceKey(collectionSlug, view.slug);
      const columns = clientProps.columnState?.length
        ? clientProps.columnState.map(({ accessor, active }) => ({ accessor, active }))
        : resolveViewColumnPreferences({
            defaultFields: view.defaultFields,
            useAsTitle: collectionConfig.admin.useAsTitle,
          });

      grouped = await renderGroupedTable({
        baseFilter: clientProps.baseFilter,
        canCreate: clientProps.hasCreatePermission,
        access,
        clientCollectionConfig: getClientConfig({
          config: payload.config,
          i18n,
          importMap: payload.importMap,
          user: user ?? null,
        }).collections.find(({ slug }) => slug === collectionSlug)!,
        collapsed: toKeys((await readViewPreference(req, groupsKey))?.collapsed),
        collectionConfig,
        columns,
        enableRowSelections: clientProps.enableRowSelections ?? true,
        fieldPermissions: permissions?.collections?.[collectionSlug]?.fields,
        groupBy,
        inlineAdd: addSetup,
        limit,
        navigationLabel,
        preferenceKey: groupsKey,
        query,
        req,
        sort:
          typeof query.sort === 'string'
            ? query.sort
            : (props.listPreferences?.sort ??
              (typeof collectionConfig.defaultSort === 'string'
                ? collectionConfig.defaultSort
                : undefined)),
        viewType: clientProps.viewType,
      });

      if (grouped) summaryGroupBy = groupBy.replace(/^-/, '');
    }

    if (!groupBy) inlineAdd = addSetup?.();

    grid = {
      ...readGridSettings(setup.preference, {
        defaultWidths: columnWidths({
          collectionConfig,
          columns: (clientProps.columnState ?? [])
            .filter(({ active }) => active)
            .map(({ accessor }) => accessor),
        }),
        rowHeight: view.rowHeight,
        titleColumn: collectionConfig.admin.useAsTitle,
      }),
      preferenceKey: setup.preferenceKey,
      ...(setup.base ? { rowHeightBase: setup.base.rowHeight } : {}),
    };

    adjusted = setup.adjusted;
    summaryBase = setup.base?.summary;

    summary = await resolveSummaryProps({
      collectionConfig,
      columns: (clientProps.columnState ?? []).map(({ accessor }) => accessor),
      defaults: view.summary,
      preference: setup.preference,
      preferenceKey: setup.preferenceKey,
      query,
      req,
    });
  }

  const docs = (data as { docs?: Row[] } | undefined)?.docs ?? [];
  const isEmpty = grouped
    ? grouped.totalDocs === 0
    : docs.length === 0 && !clientProps.groupedData?.length;

  const empty: ListEmpty | undefined =
    isList && isEmpty && !loadError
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

  const useAsDone = (collectionConfig.admin.custom?.frogbot as { useAsDone?: string } | undefined)
    ?.useAsDone;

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
      live={publishesChanges(collectionConfig)}
      droppedFilter={droppedFilter}
      empty={empty}
      grid={grid}
      inlineAdd={loadError ? undefined : inlineAdd}
      editableCells={editableCells}
      editableColumns={editableColumns}
      isEmpty={isEmpty}
      loadError={loadError}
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
      adjusted={adjusted}
      rowColors={rowColors}
      summary={
        summary && {
          ...summary,
          ...(summaryBase ? { base: summaryBase } : {}),
          ...(summaryGroupBy ? { groupBy: summaryGroupBy } : {}),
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
