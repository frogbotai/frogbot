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
  Description?: ReactNode;
  enableColumns: boolean;
  enableSort?: boolean;
  /** Below the view, such as the list's page controls. */
  Footer?: ReactNode;
  hasCreateButton: boolean;
  hasCreatePermission: boolean;
  hasDeletePermission: boolean;
  /** At the end of the tabs row (the title row in Trash), such as the list's selection. */
  HeaderActions?: ReactNode[];
  /** The view's own `Loading` component, for client views to show in place of their skeleton. */
  CustomLoading?: ReactNode;
  /** The view's own `NoResults` component, for client views that say why they're empty. */
  CustomNoResults?: ReactNode;
  isEmpty: boolean;
  listMenuItems?: ReactNode[];
  manualSortField?: string;
  newDocumentURL: string;
  NoResults: ReactNode;
  tabs: ViewTab[];
  title?: string;
  /** At the end of the tabs row (beside the title in Trash), such as the list's Bulk upload. */
  TitleActions?: ReactNode[];
  Toolbar?: ReactNode[];
  type: string;
  viewType?: ViewTypes;
};

/**
 * The one frame every collection view renders in: the title in Payload's app header row (Trash keeps
 * its breadcrumb and title row), the view tabs right under it, Payload's list controls with the
 * view's toolbar, the view's slots and its empty state.
 * It uses Payload's list markup, so each view's header and toolbar match the list's. Records open
 * in the record side panel beside it.
 */
export function CollectionViewFrame(props: CollectionViewFrameProps) {
  return (
    <RecordPanelProvider collectionSlug={props.collectionSlug}>
      <Frame {...props} />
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

type FrameStepNavProps = {
  isTrash: boolean;
  listHref?: string;
  panelOpen: boolean;
  pluralLabel: string;
  title: string;
};

function FrameStepNav({ isTrash, listHref, panelOpen, pluralLabel, title }: FrameStepNavProps) {
  const { i18n } = useTranslation();
  const { setStepNav, stepNav } = useStepNav();
  const pathname = usePathname();
  const trashLabel = i18n.t('general:trash');
  const ownNav = useRef<typeof stepNav>(null);
  const closedNav = useRef<typeof stepNav>(null);
  const wasOpen = useRef(panelOpen);

  useEffect(() => {
    const nav = isTrash
      ? [{ label: pluralLabel, url: listHref }, { label: trashLabel }]
      : [{ label: <h1 className="list-header__title fb-view-title">{title}</h1> }];

    ownNav.current = nav;
    setStepNav(nav);
  }, [isTrash, listHref, pathname, pluralLabel, setStepNav, title, trashLabel]);

  useEffect(() => {
    if (wasOpen.current && !panelOpen) setStepNav(closedNav.current ?? ownNav.current ?? []);
    wasOpen.current = panelOpen;
  }, [panelOpen, setStepNav]);

  useEffect(() => {
    if (!panelOpen) closedNav.current = stepNav;
  }, [panelOpen, stepNav]);

  return null;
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
  const pathname = usePathname();

  const collectionConfig = getEntityConfig({ collectionSlug: props.collectionSlug });
  const pluralLabel = getTranslation(collectionConfig.labels.plural, i18n);
  const isTrash = props.viewType === 'trash';
  const listHref = props.tabs[0]?.href;

  const title = props.title ?? pluralLabel;

  useRecordLinks({ collectionSlug: props.collectionSlug, disabled: isTrash, viewRef });

  const loading = useLoadingTab(pathname);
  const tabs = loading.tab
    ? props.tabs.map((tab) => ({ ...tab, active: tab.slug === loading.tab?.slug }))
    : props.tabs;

  const showView = !props.isEmpty || loading.skeleton;
  const hasTabs = props.tabs.length > 1;
  const titleActions = props.TitleActions?.length ? (
    <div className="list-header__title-actions">{props.TitleActions}</div>
  ) : null;

  const headerActions = props.HeaderActions?.length ? (
    <div className="list-header__actions">{props.HeaderActions}</div>
  ) : null;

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
        <FrameStepNav
          isTrash={isTrash}
          listHref={listHref}
          panelOpen={panelOpen}
          pluralLabel={pluralLabel}
          title={title}
        />
        {props.BeforeList}
        <header className="list-header">
          {isTrash ? (
            <div className="list-header__content">
              <div className="list-header__title-and-actions">
                <h1 className="list-header__title">{title}</h1>
                {titleActions}
              </div>
              {headerActions}
            </div>
          ) : null}
          {props.Description || hasTabs || (!isTrash && (titleActions || headerActions)) ? (
            <div className="list-header__after-header-content">
              {props.Description ? (
                <div className="collection-list__sub-header">{props.Description}</div>
              ) : null}
              <div className={`${baseClass}__tabs-row`}>
                {hasTabs ? (
                  <ViewLoadingContext value={loading.start}>
                    <ViewTabs collectionSlug={props.collectionSlug} tabs={tabs} />
                  </ViewLoadingContext>
                ) : null}
                {!isTrash && (titleActions || headerActions) ? (
                  <div className={`${baseClass}__tabs-actions`}>
                    {titleActions}
                    {headerActions}
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </header>
        <ViewControls
          beforeActions={props.Toolbar}
          collectionConfig={collectionConfig}
          collectionSlug={props.collectionSlug}
          enableColumns={props.enableColumns}
          enableSort={props.enableSort}
          hasCreatePermission={props.hasCreatePermission && !props.hasCreateButton && !isTrash}
          hasDeletePermission={props.hasDeletePermission}
          listMenuItems={props.listMenuItems?.length ? props.listMenuItems : undefined}
          manualSortField={props.manualSortField}
          newDocumentURL={props.newDocumentURL}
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
