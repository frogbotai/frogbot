import { getTranslation, type I18nClient } from '@payloadcms/translations';
import { NoListResults, ViewDescription } from '@payloadcms/ui';
import { RenderServerComponent } from '@payloadcms/ui/elements/RenderServerComponent';
import type { ImportMap, PayloadComponent, SanitizedCollectionConfig, ViewTypes } from 'payload';
import { formatAdminURL } from 'payload/shared';
import type { ReactNode } from 'react';

import { renderNavIcon } from '../elements/Nav/renderNavIcon.js';
import type { ViewTab } from '../elements/ViewTabs/index.client.js';
import { mergePaths, setPath } from './cells.js';
import type { RuntimeCollectionView } from './collectionViews.js';
import { CreateRecordButton } from './controls/CreateRecordButton.client.js';
import { sortString, type ViewDefaults } from './controls/toolbarState.js';
import { createLabelFor } from './createLabel.js';
import { pinnedValues } from './groups/keys.js';
import { fieldLabelAt } from './List/listEmpty.js';
import { ResetViewMenuItem } from './ResetViewMenuItem.client.js';
import { BandsMenuItems } from './Timeline/BandsMenuItems.client.js';

/** A view's tab icon when it sets none. */
export const VIEW_TYPE_ICONS: Record<string, string> = {
  board: 'kanban',
  calendar: 'calendar',
  custom: 'dashboard',
  gallery: 'tile',
  list: 'list',
  table: 'table',
  timeline: 'timeline',
};

type ViewMetadata = { label: string; path: string; slug: string; type: string };

type SlotComponent = PayloadComponent | PayloadComponent[] | undefined;

export type FrameSlotsArgs = {
  activeSlug?: string;
  adminRoute: string;
  collectionConfig: SanitizedCollectionConfig;
  hasCreatePermission: boolean;
  hasDeletePermission: boolean;
  i18n: I18nClient;
  importMap: ImportMap;
  /** Extra props for the view's own `NoResults`, such as the list's `reason`. */
  noResultsProps?: Record<string, unknown>;
  runtime: RuntimeCollectionView[];
  serverProps: object;
  view?: RuntimeCollectionView;
  views: ViewMetadata[];
  viewType?: ViewTypes;
};

/** The pieces of the shared view frame that every view type renders on the server. */
export type FrameSlots = {
  AfterList?: ReactNode;
  AfterListTable?: ReactNode;
  BeforeList?: ReactNode;
  BeforeListTable?: ReactNode;
  /** The view's own `Loading` component, for client views to show in place of their skeleton. */
  CustomLoading?: ReactNode;
  /** The view's own `NoResults` component, for client views that say why they're empty. */
  CustomNoResults?: ReactNode;
  /** The collection's own `CreateButton`, in place of the create button named for the record. */
  CreateButton?: ReactNode;
  /** The create button's label, `New task`. */
  createLabel: string;
  Description?: ReactNode;
  hasCreateButton: boolean;
  newDocumentURL: string;
  NoResults: ReactNode;
  tabs: ViewTab[];
  title?: string;
  createDefaults?: Record<string, unknown>;
  Toolbar?: ReactNode[];
  /** The view's own sort and grouping, which the toolbar's clear buttons return to. */
  viewDefaults: ViewDefaults;
  /**
   * The active view's own actions, its `menuItems` and Reset to default, at the end of the toolbar's
   * `More options` menu after the collection's actions.
   */
  viewMenuItems?: ReactNode[];
};

export function buildViewTabs({
  activeSlug,
  adminRoute,
  collectionConfig,
  i18n,
  importMap,
  runtime,
  serverProps,
  views,
  viewType,
}: FrameSlotsArgs): ViewTab[] {
  const slug = collectionConfig.slug;
  const href = (path: string) =>
    formatAdminURL({ adminRoute, path: `/collections/${slug}${path}` });

  const icon = (value: unknown) =>
    renderNavIcon({
      className: 'fb-view-tabs__icon',
      icon: value as string | undefined,
      importMap,
      serverProps,
      size: 16,
    });

  const isListPage = viewType !== 'trash' && viewType !== 'hierarchy';
  const group = runtime.find((item) => item.slug === activeSlug)?.group;
  const siblings = views.filter(
    (view) => runtime.find((item) => item.slug === view.slug)?.group === group,
  );

  const tabs: ViewTab[] = siblings.map((view) => {
    const config = runtime.find(({ slug: key }) => key === view.slug);
    const columns =
      config?.type === 'list'
        ? (config.defaultFields?.length
            ? config.defaultFields
            : [collectionConfig.admin.useAsTitle ?? 'id']
          ).map((path) => fieldLabelAt(collectionConfig, path, i18n))
        : undefined;

    return {
      active: isListPage && view.slug === activeSlug,
      ...(columns ? { columns } : {}),
      href: href(view.path),
      icon: icon(config?.icon ?? VIEW_TYPE_ICONS[view.type]),
      label: view.label,
      remember: !group,
      slug: view.slug,
    };
  });

  if (collectionConfig.hierarchy) {
    tabs.push({
      active: viewType === 'hierarchy',
      href: `${href('')}?view=hierarchy`,
      icon: icon('folder'),
      label: `${i18n.t('general:by')} ${getTranslation(collectionConfig.labels.singular, i18n)}`,
      placement: 'end',
      slug: 'hierarchy',
    });
  }

  if (collectionConfig.trash) {
    tabs.push({
      active: viewType === 'trash',
      href: href('/trash'),
      icon: icon('delete'),
      label: i18n.t('general:trash'),
      placement: 'end',
      slug: 'trash',
    });
  }

  return tabs;
}

function slotsFor(view: RuntimeCollectionView | undefined) {
  const components = view?.components as Record<string, SlotComponent> | undefined;

  return {
    afterTable:
      components?.afterTable ??
      components?.afterColumns ??
      components?.afterCalendar ??
      components?.afterCards ??
      components?.afterTimeline,
    afterView: components?.afterView,
    beforeTable:
      components?.beforeTable ??
      components?.beforeColumns ??
      components?.beforeCalendar ??
      components?.beforeCards ??
      components?.beforeTimeline,
    beforeView: components?.beforeView,
    Loading: components?.Loading,
    menuItems: components?.menuItems,
    NoResults: components?.NoResults,
    toolbar: components?.toolbar,
  };
}

/**
 * Renders the shared frame's slots for a view: tabs, description, toolbar, menu, the slots around
 * the view and its empty state. `skipLayoutSlots` leaves the slots around the view and its menu items
 * to the caller: the list view gets them rendered from Payload's own `listMenuItems` and list slots.
 */
export function buildFrameSlots(args: FrameSlotsArgs & { skipLayoutSlots?: boolean }): FrameSlots {
  const { collectionConfig, hasCreatePermission, hasDeletePermission, i18n, importMap } = args;
  const collectionSlug = collectionConfig.slug;
  const newDocumentURL = formatAdminURL({
    adminRoute: args.adminRoute,
    path: `/collections/${collectionSlug}/create`,
  });

  const clientProps = { collectionSlug, hasCreatePermission, hasDeletePermission, newDocumentURL };
  const render = (Component: SlotComponent, extra?: Record<string, unknown>) =>
    Component
      ? RenderServerComponent({
          Component,
          clientProps: extra ? { ...clientProps, ...extra } : clientProps,
          importMap,
          serverProps: args.serverProps,
        })
      : undefined;

  const slots = slotsFor(args.view);
  const isTrash = args.viewType === 'trash';
  const CreateButton =
    isTrash || args.view?.hideCreate
      ? undefined
      : (collectionConfig.admin.components as { CreateButton?: PayloadComponent } | undefined)
          ?.CreateButton;

  const createButton = (key: string) =>
    CreateButton ? (
      <div className="fb-create-button" key={key}>
        {render(CreateButton)}
      </div>
    ) : null;

  const toolbar = slots.toolbar ? [render(slots.toolbar)].flat() : [];
  const createLabel = createLabelFor(collectionConfig, i18n);

  const description = collectionConfig.admin.description;
  const Description =
    render(collectionConfig.admin.components?.Description) ??
    (description && typeof description !== 'function' ? (
      <ViewDescription collectionSlug={collectionSlug} description={description} />
    ) : undefined);

  const CustomNoResults = render(slots.NoResults, args.noResultsProps);
  const NoResults =
    CustomNoResults ??
    (isTrash ? (
      <NoListResults
        description={i18n.t('general:noTrashResults', {
          label: getTranslation(collectionConfig.labels.plural, i18n),
        })}
        withMargin
      />
    ) : (
      <NoListResults
        Actions={
          CreateButton
            ? [createButton('create')]
            : hasCreatePermission
              ? [<CreateRecordButton id="empty-create" key="create" label={createLabel} />]
              : []
        }
        description={i18n.t('general:noResultsDescription')}
        title={i18n.t('general:noResultsFound')}
        withMargin
      />
    ));

  const menuItems =
    slots.menuItems && !args.skipLayoutSlots ? [render(slots.menuItems)].flat() : [];

  const reset =
    args.view && args.view.type !== 'custom' && !isTrash ? (
      <ResetViewMenuItem
        collectionSlug={collectionSlug}
        key="reset-view"
        resetListPreference={args.view.type === 'list'}
        viewSlug={args.view.slug}
      />
    ) : null;

  const bands =
    args.view?.type === 'timeline' && !isTrash ? (
      <BandsMenuItems
        collectionSlug={collectionSlug}
        key="timeline-bands"
        viewSlug={args.view.slug}
      />
    ) : null;

  const view = args.view as { defaultSort?: unknown; groupBy?: string; type?: string } | undefined;
  const viewDefaults: ViewDefaults = {
    groupBy: view?.groupBy,
    groupRequired: view?.type === 'board',
    sort: sortString(
      view?.type === 'board'
        ? view.defaultSort
        : (view?.defaultSort ?? collectionConfig.defaultSort),
    ),
  };

  return {
    ...(args.skipLayoutSlots
      ? {}
      : {
          AfterList: render(slots.afterView),
          AfterListTable: render(slots.afterTable),
          BeforeList: render(slots.beforeView),
          BeforeListTable: render(slots.beforeTable),
        }),
    CustomLoading: render(slots.Loading),
    CreateButton: CreateButton ? createButton('create-button') : undefined,
    createLabel,
    CustomNoResults,
    Description,
    hasCreateButton: Boolean(CreateButton),
    newDocumentURL,
    NoResults,
    tabs: buildViewTabs(args),
    ...(args.view?.group
      ? {
          title: args.view.group,
          createDefaults: mergePaths(
            ...Object.entries(pinnedValues(args.view.filter)).map(([path, value]) =>
              setPath(path, value),
            ),
          ),
        }
      : {}),
    Toolbar: toolbar.length ? toolbar : undefined,
    viewDefaults,
    viewMenuItems: [...menuItems, ...(bands ? [bands] : []), ...(reset ? [reset] : [])],
  };
}
