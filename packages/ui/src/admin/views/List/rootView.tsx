import { renderListView } from '@payloadcms/ui/views/List';
import { type CollectionView, LIST_DEFAULT_LIMIT } from 'frogbot';
import type { AdminViewServerProps, ListQuery, ListViewServerProps } from 'payload';
import type { ReactNode } from 'react';

import { BoardView } from '../Board/index.js';
import { CalendarView } from '../Calendar/index.js';
import { getRuntimeViews, resolveCollectionViews, withPageProps } from '../collectionViews.js';
import { CustomCollectionView } from '../CustomCollectionView.js';
import { GalleryView } from '../Gallery/index.js';
import { TimelineView } from '../Timeline/index.js';
import { viewConfigValues } from '../viewBase.js';
import { resolveViewSetup } from '../viewSetup.js';

const FIRST_VIEWS: Record<
  Exclude<CollectionView['type'], 'list'>,
  (props: AdminViewServerProps) => Promise<ReactNode>
> = {
  board: BoardView,
  calendar: CalendarView,
  custom: CustomCollectionView,
  gallery: GalleryView,
  timeline: TimelineView,
};

/** Whether the route is the collection's own root, `/collections/<slug>`. */
export function isCollectionRoot(params: ListViewServerProps['params']): boolean {
  const segments = (params as { segments?: unknown } | undefined)?.segments;

  return Array.isArray(segments) && segments.length === 2;
}

/**
 * Whether Payload renders the list in a relationship drawer. It does so through a server function
 * with the collection root's params, so only the server action header tells it from the page.
 */
export async function isDrawer(props: ListViewServerProps): Promise<boolean> {
  return isCollectionRoot(props.params) && (await props.server.getHeaders()).has('next-action');
}

/** The first view, rendered at the collection root with the list's server props. */
export async function renderFirstView(
  type: Exclude<CollectionView['type'], 'list'>,
  props: ListViewServerProps,
): Promise<ReactNode> {
  return FIRST_VIEWS[type](await withPageProps(props));
}

function routeList(props: AdminViewServerProps) {
  const views = getRuntimeViews({ collectionConfig: props.initPageResult.collectionConfig });
  const slug = (props.params?.segments as string[] | undefined)?.at(-1);
  const lists = views.filter((view) => view.type === 'list');

  return lists.find((view) => view.slug === slug) ?? (lists.length === 1 ? lists[0] : undefined);
}

/**
 * The query a later list renders with: its own saved setup or the URL's, with every setting left
 * unset filled from the list's defaults. Payload otherwise fills them from its shared
 * `collection-<slug>` preference, which the first view at the root writes.
 */
export async function resolveListRouteQuery(
  props: AdminViewServerProps,
): Promise<ListQuery | undefined> {
  const { collectionConfig, permissions, req } = props.initPageResult;
  if (!collectionConfig || !permissions?.collections?.[collectionConfig.slug]?.read) return;

  const view = routeList(props);
  if (view?.type !== 'list') return;

  const defaultLimit = collectionConfig.admin.pagination?.defaultLimit ?? LIST_DEFAULT_LIMIT;
  const { query } = await resolveViewSetup({
    clearRefused: false,
    collectionSlug: collectionConfig.slug,
    config: viewConfigValues(view, { defaultLimit, defaultSort: collectionConfig.defaultSort }),
    defaultLimit,
    query: req.query ?? {},
    req,
    viewSlug: view.slug,
  });

  return {
    ...query,
    columns: query.columns ?? [],
    groupBy: query.groupBy ?? view.groupBy ?? '',
    limit: query.limit ?? defaultLimit,
    sort:
      query.sort ??
      (typeof collectionConfig.defaultSort === 'string' ? collectionConfig.defaultSort : ''),
  };
}

/**
 * A list that isn't the first view has its own route, which Payload gives no list data. Renders it
 * through Payload's list renderer, as Payload's trash route does, with the list's own query.
 */
export async function renderListRoute(props: AdminViewServerProps): Promise<ReactNode> {
  try {
    const view = routeList(props);
    const config = props.initPageResult.collectionConfig;

    if (config && !view) return props.server.notFound();

    if (view?.access && config) {
      const { views } = await resolveCollectionViews({
        collectionConfig: config,
        req: props.initPageResult.req,
      });

      if (!views.some((item) => item.slug === view.slug)) return props.server.notFound();
    }

    const scoped =
      view?.group && config
        ? {
            ...config,
            admin: {
              ...config.admin,
              baseFilter: () => view.filter ?? null,
              defaultColumns: view.defaultFields,
              pagination: { ...config.admin.pagination, ...view.pagination },
              components: {
                ...config.admin.components,
                beforeList: view.components?.beforeView,
                afterList: view.components?.afterView,
                beforeListTable: view.components?.beforeTable,
                afterListTable: view.components?.afterTable,
                listMenuItems: view.components?.menuItems,
              },
            },
            defaultSort: view.defaultSort ?? config.defaultSort,
          }
        : config;

    const page =
      scoped === config
        ? props
        : {
            ...props,
            initPageResult: { ...props.initPageResult, collectionConfig: scoped },
          };

    const { List } = await renderListView({
      ...page,
      query: await resolveListRouteQuery(page),
      ComponentOverride: '@frogbotai/ui/admin/rsc#ListView',
      enableRowSelections: true,
      viewType: 'list',
    });

    return List;
  } catch (error) {
    if (error instanceof Error && error.message === 'not-found') return props.server.notFound();
    throw error;
  }
}
