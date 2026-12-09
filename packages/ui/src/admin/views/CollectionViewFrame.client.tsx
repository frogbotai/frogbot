'use client';

import './CollectionViewShell.css';
import './records/records.css';

import { getTranslation } from '@payloadcms/translations';
import {
  useConfig,
  usePathname,
  useRouteTransition,
  useStepNav,
  useTranslation,
} from '@payloadcms/ui';
import type { ViewTypes } from 'payload';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { type ViewTab, ViewTabs } from '../elements/ViewTabs/index.client.js';
import { CreateDefaultsProvider } from './controls/createDefaults.client.js';
import { CreateRecordButton } from './controls/CreateRecordButton.client.js';
import type { ViewDefaults } from './controls/toolbarState.js';
import { ViewControls, type ViewControlsProps } from './controls/ViewControls.client.js';
import { ListSkeleton } from './List/ListSkeleton.js';
import { RecordPanel } from './panel/RecordPanel.client.js';
import { RecordPanelProvider, useRecordPanel } from './panel/RecordPanelProvider.client.js';
import { useRecordLinks } from './panel/useRecordLinks.js';
import { SaveStatus } from './records/SaveStatus.client.js';
import { useDelayedFlag } from './records/useViewRecords.js';
import { PROGRESS_DELAY } from './states/useViewStates.js';
import { ViewLoadingContext } from './states/ViewLoading.js';
import { ViewSlotsContext } from './states/ViewSlots.js';
import { useMeasuredViewWidth, ViewWidthContext } from './viewWidth.js';

const baseClass = 'collection-view';

export type CollectionViewFrameProps = {
  AfterList?: ReactNode;
  AfterListTable?: ReactNode;
  BeforeList?: ReactNode;
  BeforeListTable?: ReactNode;
  children: ReactNode;
  collectionSlug: string;
  /** Payload list controls props the list view passes through, such as rendered filters. */
  controls?: Partial<ViewControlsProps>;
  /** The collection's own `CreateButton`, in place of the create button named for the record. */
  CreateButton?: ReactNode;
  /** The create button's label, `New task`. */
  createLabel: string;
  Description?: ReactNode;
  /** The view's own choices for the toolbar's `Display` menu, such as the list's row height. */
  displayOptions?: ReactNode;
  enableColumns: boolean;
  enableSort?: boolean;
  /** Below the view, such as the list's page controls. */
  Footer?: ReactNode;
  hasCreateButton: boolean;
  hasCreatePermission: boolean;
  hasDeletePermission: boolean;
  /** In the header's action area, such as the list's selection. */
  HeaderActions?: ReactNode[];
  /** The view's own `Loading` component, for client views to show in place of their skeleton. */
  CustomLoading?: ReactNode;
  /** The view's own `NoResults` component, for client views that say why they're empty. */
  CustomNoResults?: ReactNode;
  isEmpty: boolean;
  /** Collection actions for the toolbar's menu, such as AI bulk runs. View actions go in `viewMenuItems`. */
  listMenuItems?: ReactNode[];
  manualSortField?: string;
  newDocumentURL: string;
  NoResults: ReactNode;
  tabs: ViewTab[];
  title?: string;
  /** Beside the title, such as the list's Bulk upload. */
  TitleActions?: ReactNode[];
  Toolbar?: ReactNode[];
  type: string;
  /** The view's own sort and grouping, which the toolbar's clear buttons return to. */
  viewDefaults?: ViewDefaults;
  /** The active view's own actions, in the menu on its tab. */
  viewMenuItems?: ReactNode[];
  viewType?: ViewTypes;
};

/**
 * The one frame every collection view renders in: Payload's list header with the view tabs under
 * the title, Payload's list controls with the view's toolbar, the view's slots and its empty state.
 * It uses Payload's list markup, so each view's header and toolbar match the list's. Records open
 * in the record side panel beside it.
 */
export function CollectionViewFrame(props: CollectionViewFrameProps) {
  return (
    <RecordPanelProvider collectionSlug={props.collectionSlug}>
      <CreateDefaultsProvider>
        <Frame {...props} />
      </CreateDefaultsProvider>
    </RecordPanelProvider>
  );
}

function useLoadingTab(pathname: string) {
  const { isTransitioning } = useRouteTransition();
  const [tab, setTab] = useState<ViewTab>();
  const seen = useRef(false);
  const skeleton = useDelayedFlag(Boolean(tab?.columns) && isTransitioning, PROGRESS_DELAY);

  useEffect(() => {
    setTab(undefined);
  }, [pathname]);

  useEffect(() => {
    if (isTransitioning) seen.current = true;
    else if (seen.current) {
      seen.current = false;
      setTab(undefined);
    }
  }, [isTransitioning]);

  return { skeleton: skeleton && Boolean(tab?.columns), start: setTab, tab };
}

function Frame(props: CollectionViewFrameProps) {
  const { i18n } = useTranslation();
  const { enabled, openId, state } = useRecordPanel();
  const mainRef = useRef<HTMLElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const [viewWidth, measureView] = useMeasuredViewWidth();
  const setView = useCallback(
    (element: HTMLDivElement | null) => {
      viewRef.current = element;
      measureView(element);
    },
    [measureView],
  );

  const panelOpen = state.mode !== 'closed';
  const { getEntityConfig } = useConfig();
  const { setStepNav } = useStepNav();
  const pathname = usePathname();

  const collectionConfig = getEntityConfig({ collectionSlug: props.collectionSlug });
  const pluralLabel = getTranslation(collectionConfig.labels.plural, i18n);
  const isTrash = props.viewType === 'trash';
  const listHref = props.tabs[0]?.href;
  const trashLabel = i18n.t('general:trash');

  useEffect(() => {
    setStepNav(
      isTrash
        ? [{ label: pluralLabel, url: listHref }, { label: trashLabel }]
        : [{ label: pluralLabel }],
    );
  }, [isTrash, listHref, panelOpen, pathname, pluralLabel, setStepNav, trashLabel]);

  useRecordLinks({ collectionSlug: props.collectionSlug, disabled: isTrash, viewRef });

  const loading = useLoadingTab(pathname);
  const tabs = loading.tab
    ? props.tabs.map((tab) => ({ ...tab, active: tab.slug === loading.tab?.slug }))
    : props.tabs;

  const showView = !props.isEmpty || loading.skeleton;
  const menu = [
    ...(props.tabs.length > 1 ? [] : (props.viewMenuItems ?? [])),
    ...(props.listMenuItems ?? []),
  ];

  const slots = useMemo(
    () => ({ Loading: props.CustomLoading, NoResults: props.CustomNoResults }),
    [props.CustomLoading, props.CustomNoResults],
  );

  return (
    <>
      <main
        ref={mainRef}
        className={[
          'collection-list',
          `collection-list--${props.collectionSlug}`,
          baseClass,
          `${baseClass}--${props.type}`,
        ].join(' ')}
      >
        {props.BeforeList}
        <header className="list-header">
          <div className="list-header__content">
            <div className="list-header__title-and-actions">
              <h1 className="list-header__title">{props.title ?? pluralLabel}</h1>
              {props.TitleActions?.length ? (
                <div className="list-header__title-actions">{props.TitleActions}</div>
              ) : null}
            </div>
            {props.HeaderActions?.length ? (
              <div className="list-header__actions">{props.HeaderActions}</div>
            ) : null}
          </div>
          {props.Description || props.tabs.length > 1 ? (
            <div className="list-header__after-header-content">
              {props.Description ? (
                <div className="collection-list__sub-header">{props.Description}</div>
              ) : null}
              <ViewLoadingContext value={loading.start}>
                <ViewTabs
                  collectionSlug={props.collectionSlug}
                  menuItems={props.viewMenuItems}
                  tabs={tabs}
                />
              </ViewLoadingContext>
            </div>
          ) : null}
        </header>
        <ViewControls
          beforeActions={props.Toolbar}
          collectionConfig={collectionConfig}
          collectionSlug={props.collectionSlug}
          disableQueryPresets
          displayOptions={props.displayOptions}
          enableColumns={props.enableColumns}
          enableGroupBy={props.type !== 'calendar'}
          enableSort={props.enableSort}
          hasCreatePermission={false}
          hasDeletePermission={props.hasDeletePermission}
          layoutToggle={
            isTrash
              ? undefined
              : (props.CreateButton ??
                (props.hasCreatePermission ? (
                  <CreateRecordButton label={props.createLabel} />
                ) : undefined))
          }
          listMenuItems={menu.length ? menu : undefined}
          manualSortField={props.manualSortField}
          newDocumentURL={props.newDocumentURL}
          viewDefaults={props.viewDefaults}
          viewType={props.viewType}
          {...props.controls}
        />
        {props.BeforeListTable}
        {props.isEmpty && !loading.skeleton ? props.NoResults : null}
        {showView ? (
          <div
            className={`${baseClass}__view`}
            data-open-record={openId}
            data-record-panel={enabled ? '' : undefined}
            data-width={viewWidth}
            ref={setView}
          >
            <ViewWidthContext value={viewWidth}>
              <ViewSlotsContext value={slots}>
                {loading.skeleton ? (
                  <ListSkeleton columns={loading.tab?.columns} rows={8} />
                ) : (
                  props.children
                )}
              </ViewSlotsContext>
            </ViewWidthContext>
          </div>
        ) : null}
        {props.AfterListTable}
        {props.AfterList}
        {props.Footer}
      </main>
      <RecordPanel viewRef={mainRef} />
      <SaveStatus />
    </>
  );
}
