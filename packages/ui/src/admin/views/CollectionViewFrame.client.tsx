'use client';

import './CollectionViewShell.css';
import './records/records.css';

import { getTranslation } from '@payloadcms/translations';
import {
  PopupList,
  useConfig,
  useListQuery,
  usePathname,
  useRouteTransition,
  useStepNav,
  useTranslation,
} from '@payloadcms/ui';
import type { ViewTypes } from 'payload';
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useDelayedFlag } from '../../hooks/use-delayed-flag.js';
import { type ViewTab, ViewTabs } from '../elements/ViewTabs/index.client.js';
import { appendQuery } from './cells.js';
import { CreateDefaultsProvider } from './controls/createDefaults.client.js';
import { CreateRecordButton } from './controls/CreateRecordButton.client.js';
import { ViewControls, type ViewControlsProps } from './controls/ViewControls.client.js';
import type { FrameSlots } from './frame.js';
import { ListSkeleton } from './List/ListSkeleton.js';
import { type StepNav, ViewStepNav } from './panel/PanelSlots.client.js';
import { RecordPanel } from './panel/RecordPanel.client.js';
import { useRecordPanel } from './panel/recordPanelContext.client.js';
import { RecordPanelProvider } from './panel/RecordPanelProvider.client.js';
import { useRecordLinks } from './panel/useRecordLinks.js';
import { SaveStatus } from './records/SaveStatus.client.js';
import { PROGRESS_DELAY } from './states/useViewStates.js';
import { ViewLoadingContext } from './states/ViewLoading.js';
import { ViewSlotsContext } from './states/ViewSlots.js';
import { useMeasuredViewWidth, ViewWidthContext } from './viewWidth.js';

const baseClass = 'collection-view';

export type CollectionViewFrameProps = FrameSlots & {
  children: ReactNode;
  collectionSlug: string;
  /** Payload list controls props the list view passes through, such as rendered filters. */
  controls?: Partial<ViewControlsProps>;
  /** The view's own choices for the toolbar's `Display` menu, such as the list's row height. */
  displayOptions?: ReactNode;
  enableColumns: boolean;
  enableSort?: boolean;
  /** Below the view, such as the list's page controls. */
  Footer?: ReactNode;
  hasCreatePermission: boolean;
  hasDeletePermission: boolean;
  isEmpty: boolean;
  /** Collection actions for the toolbar's menu, such as AI bulk runs. View actions go in `viewMenuItems`. */
  listMenuItems?: ReactNode[];
  manualSortField?: string;
  /**
   * The bulk selection, such as the list's count and bulk actions. While it renders anything, it
   * replaces the toolbar row in place, so the tabs and rows never move.
   */
  Selection?: ReactNode;
  title?: string;
  createDefaults?: Record<string, unknown>;
  /** At the end of the tabs row (beside the title in Trash), such as the list's Bulk upload. */
  TitleActions?: ReactNode[];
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
      <CreateDefaultsProvider initial={props.createDefaults}>
        <Frame {...props} />
      </CreateDefaultsProvider>
    </RecordPanelProvider>
  );
}

function useLoadingTab(pathname: string) {
  const { isTransitioning } = useRouteTransition();
  const [tab, setTab] = useState<ViewTab>();
  const skeleton = useDelayedFlag(Boolean(tab?.columns) && isTransitioning, PROGRESS_DELAY);

  useEffect(() => {
    setTab(undefined);
  }, [pathname]);

  useEffect(() => {
    if (!isTransitioning) setTab(undefined);
  }, [isTransitioning]);

  return { skeleton: skeleton && Boolean(tab?.columns), start: setTab, tab };
}

type FrameStepNavProps = {
  isTrash: boolean;
  keptNav: RefObject<StepNav | null>;
  listHref?: string;
  panelOpen: boolean;
  pluralLabel: string;
  title: string;
};

function FrameStepNav({
  isTrash,
  keptNav,
  listHref,
  panelOpen,
  pluralLabel,
  title,
}: FrameStepNavProps) {
  const { i18n } = useTranslation();
  const { setStepNav, stepNav } = useStepNav();
  const pathname = usePathname();
  const trashLabel = i18n.t('general:trash');
  const ownNav = useRef<StepNav>(null);

  useEffect(() => {
    const nav = isTrash
      ? [{ label: pluralLabel, url: listHref }, { label: trashLabel }]
      : [{ label: <h1 className="list-header__title fb-view-title">{title}</h1> }];

    ownNav.current = nav;
    keptNav.current = nav;
    setStepNav(nav);
  }, [isTrash, keptNav, listHref, pathname, pluralLabel, setStepNav, title, trashLabel]);

  useEffect(() => {
    if (!panelOpen) {
      keptNav.current = stepNav.length ? stepNav : ownNav.current;

      return;
    }

    const kept = keptNav.current;

    if (kept && stepNav !== kept) setStepNav(kept);
  }, [keptNav, panelOpen, setStepNav, stepNav]);

  if (isTrash || !ownNav.current || stepNav === ownNav.current) return null;

  return <h1 className="collection-view__title">{title}</h1>;
}

function Frame(props: CollectionViewFrameProps) {
  const { i18n } = useTranslation();
  const { enabled, openId, state } = useRecordPanel();
  const mainRef = useRef<HTMLElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const keptNav = useRef<StepNav>(null);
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
  const { query } = useListQuery();
  const tabs = props.tabs.map((tab) => {
    const active = loading.tab ? tab.slug === loading.tab.slug : tab.active;

    if (!props.createDefaults || tab.placement === 'end') return { ...tab, active };

    const params = new URLSearchParams();
    appendQuery(params, 'where', query?.where);
    params.set('viewFilters', '1');
    appendQuery(params, 'search', query?.search);

    return { ...tab, active, href: `${tab.href}?${params}` };
  });

  const showView = !props.isEmpty || loading.skeleton;
  const hasTabs = props.tabs.length > 1;
  const titleActions = props.TitleActions?.length ? (
    <div className="list-header__title-actions">{props.TitleActions}</div>
  ) : null;

  const listItems = props.listMenuItems ?? [];
  const viewItems = props.viewMenuItems ?? [];
  const menu = [
    ...listItems,
    ...(listItems.length && viewItems.length
      ? [<PopupList.Divider key="view-menu-divider" />]
      : []),
    ...viewItems,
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
        <FrameStepNav
          isTrash={isTrash}
          keptNav={keptNav}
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
            </div>
          ) : null}
          {props.Description || hasTabs || (!isTrash && titleActions) ? (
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
                {!isTrash && titleActions ? (
                  <div className={`${baseClass}__tabs-actions`}>{titleActions}</div>
                ) : null}
              </div>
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
          selection={props.Selection}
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
      <ViewStepNav value={keptNav}>
        <RecordPanel viewRef={mainRef} />
      </ViewStepNav>
      <SaveStatus />
    </>
  );
}
