import { getClientConfig } from '@payloadcms/ui/utilities/getClientConfig';
import { LIST_DEFAULT_LIMIT } from 'frogbot';
import type {
  ListViewServerProps,
  PayloadRequest,
  SanitizedCollectionConfig,
  Where,
} from 'payload';
import { combineWhereConstraints, formatAdminURL } from 'payload/shared';
import * as qs from 'qs-esm';

import { redirectToLastView, type RuntimeCollectionView } from '../collectionViews.js';
import type { DeleteAccess } from '../deleteAccess.js';
import { resolveFieldAtPath } from '../fieldPath.js';
import { getGroupsPreferenceKey, resolveViewColumnPreferences } from '../preferences.js';
import { viewConfigValues } from '../viewBase.js';
import {
  clearStoredKeys,
  isFreshQuery,
  readViewPreference,
  resolveViewSetup,
  type ViewSetup,
} from '../viewSetup.js';
import { defaultColumnWidth, readGridSettings, type WidthField } from './grid/grid.js';
import type { ListGridSettings } from './grid/ListGrid.client.js';
import { type GroupedTable, renderGroupedTable } from './groupedTable.js';
import { type InlineAddSetup, resolveInlineAdd } from './inlineAddFields.js';
import { fieldLabelAt } from './listEmpty.js';
import type { ListFrameSummary } from './ListFrame.client.js';
import { hasOwnContent } from './ownContent.js';
import { isCollectionRoot } from './rootView.js';
import { resolveSummaryProps } from './summary/resolveSummaryProps.js';

/** The collection's list view, as the config describes it. */
export type ListRuntimeView = Extract<RuntimeCollectionView, { type: 'list' }>;

const PAYLOAD_LIST_KEYS: string[] = ['columns', 'groupBy', 'limit', 'sort'];

const DROPPED_FILTER = 'droppedFilter';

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

function toKeys(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((key): key is string => typeof key === 'string') : [];
}

function withDefaultGroupBy(stored: ViewSetup, groupBy: string | undefined): ViewSetup {
  return groupBy && stored.groupBy === undefined ? { ...stored, groupBy } : stored;
}

/**
 * What the collection's own list adds to Payload's: its stored setup, groups, add row, grid and
 * totals. The trash has none of it.
 */
export async function resolveListState({
  access,
  inDrawer,
  navigationLabel,
  props,
  req,
  view,
  views,
}: {
  access: DeleteAccess;
  inDrawer: boolean;
  navigationLabel?: string;
  props: ListViewServerProps;
  req: PayloadRequest;
  view: ListRuntimeView;
  views: { path: string; slug: string }[];
}): Promise<{
  adjusted: boolean;
  droppedFilter?: string;
  grid: ListGridSettings;
  grouped?: GroupedTable;
  inlineAdd?: InlineAddSetup;
  loadError?: string;
  ownContent: boolean;
  summary: ListFrameSummary;
}> {
  const { collectionConfig, i18n, limit, params, payload, permissions, server, user } = props;
  const collectionSlug = collectionConfig.slug;
  const defaultLimit = collectionConfig.admin.pagination?.defaultLimit ?? LIST_DEFAULT_LIMIT;
  const query = req.query ?? {};
  const viewPath = views.find(({ slug }) => slug === view.slug)?.path ?? '';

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

  let loadError: string | undefined;

  if (setup.queryError !== undefined) {
    loadError = payload.config.debug ? setup.queryError : 'Try again, or reset the view.';
  }

  const addSetup = resolveInlineAdd({
    canCreate: props.hasCreatePermission && props.viewType !== 'trash',
    collectionConfig,
    enabled: view.inlineAdd !== false && !inDrawer,
    permissions: permissions?.collections?.[collectionSlug],
    user,
    where: combineWhereConstraints([query.where as Where | undefined, props.baseFilter]),
  });

  const groupBy =
    typeof query.groupBy === 'string'
      ? query.groupBy
      : (props.queryPreset?.groupBy ?? props.listPreferences?.groupBy);

  let grouped: GroupedTable | undefined;

  if (groupBy && loadError === undefined) {
    const groupsKey = getGroupsPreferenceKey(collectionSlug, view.slug);
    const columns = props.columnState?.length
      ? props.columnState.map(({ accessor, active }) => ({ accessor, active }))
      : resolveViewColumnPreferences({
          defaultFields: view.defaultFields,
          useAsTitle: collectionConfig.admin.useAsTitle,
        });

    grouped = await renderGroupedTable({
      baseFilter: props.baseFilter,
      canCreate: props.hasCreatePermission,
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
      enableRowSelections: props.enableRowSelections ?? true,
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
      viewType: props.viewType,
    });
  }

  const grid = {
    ...readGridSettings(setup.preference, {
      defaultWidths: columnWidths({
        collectionConfig,
        columns: (props.columnState ?? [])
          .filter(({ active }) => active)
          .map(({ accessor }) => accessor),
      }),
      rowHeight: view.rowHeight,
      titleColumn: collectionConfig.admin.useAsTitle,
    }),
    preferenceKey: setup.preferenceKey,
    ...(setup.base ? { rowHeightBase: setup.base.rowHeight } : {}),
  };

  const summary = resolveSummaryProps({
    baseFilter: props.baseFilter,
    collectionConfig,
    columns: (props.columnState ?? []).map(({ accessor }) => accessor),
    defaults: view.summary,
    preference: setup.preference,
    preferenceKey: setup.preferenceKey,
    query,
    req,
    where: (query.where as undefined | Where) ?? props.queryPreset?.where,
  });

  return {
    adjusted: setup.adjusted,
    droppedFilter: dropped && fieldLabelAt(collectionConfig, dropped, i18n),
    grid,
    grouped,
    inlineAdd: groupBy || loadError ? undefined : addSetup?.(),
    loadError,
    ownContent: hasOwnContent({
      collectionConfig,
      columns: (props.columnState ?? [])
        .filter(({ active }) => active)
        .map(({ accessor }) => accessor),
    }),
    summary: {
      ...summary,
      base: setup.base?.summary,
      groupBy: grouped && groupBy?.replace(/^-/, ''),
    },
  };
}
