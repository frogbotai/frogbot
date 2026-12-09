'use client';

import { getTranslation } from '@payloadcms/translations';
import {
  ListSelection,
  PageControls,
  RelationshipProvider,
  SelectionProvider,
  TableColumnsProvider,
  useAuth,
  useConfig,
  useListDrawerContext,
  useListQuery,
  usePreferences,
  useRouter,
  useRouteTransition,
  useTranslation,
  useWindowInfo,
} from '@payloadcms/ui';
import type { ListViewClientProps } from 'payload';
import { type ReactNode, type RefObject, useEffect, useMemo, useRef } from 'react';

import type { ViewTab } from '../../elements/ViewTabs/index.client.js';
import { aiBulkMenuFields } from '../../fields/AI/bulk.js';
import { AIFieldListMenuItem } from '../../fields/AI/ListMenuItem.client.js';
import { CollectionViewFrame } from '../CollectionViewFrame.client.js';
import type { ViewDefaults } from '../controls/toolbarState.js';
import { useNotify } from '../notify.js';
import { useRecordPanel, useRecordPanelEvents } from '../panel/RecordPanelProvider.client.js';
import { rowRecordId } from '../panel/recordSteps.js';
import { getViewPreferenceKey } from '../preferences.js';
import { DoneRecordsProvider } from '../records/DoneRecords.client.js';
import { useDelayedFlag } from '../records/useViewRecords.js';
import { ResetViewButton, useResetView } from '../ResetViewMenuItem.client.js';
import { PROGRESS_DELAY, useClearQuery } from '../states/useViewStates.js';
import { ViewEmpty, ViewError, ViewProgress } from '../states/ViewStates.js';
import { BulkUploadButton } from './BulkUploadButton.client.js';
import { CellEditing } from './cellEdit/CellEditing.client.js';
import { CellToggleProvider } from './cellEdit/CellToggle.client.js';
import { DefaultListView } from './DefaultListView.client.js';
import {
  ListGrid,
  ListGridProvider,
  type ListGridSettings,
  useListGrid,
} from './grid/ListGrid.client.js';
import { RowHeightOptions } from './grid/RowHeightOptions.client.js';
import { ListDoneChecks } from './ListDoneChecks.client.js';
import type { ListEmpty } from './listEmpty.js';
import { ListErrorBoundary } from './ListErrorBoundary.client.js';
import { ListSummary, type ListSummaryProps } from './summary/ListSummary.client.js';

/** The footer totals' setup, resolved on the server for the collection's list view. */
export type ListFrameSummary = Omit<ListSummaryProps, 'collectionSlug' | 'containerRef'>;

export type ListFrameClientProps = {
  /** Whether the person's stored setup differs from the view's config, from the server. */
  adjusted?: boolean;
  AfterList?: ReactNode;
  AfterListTable?: ReactNode;
  BeforeList?: ReactNode;
  BeforeListTable?: ReactNode;
  /**
   * The view's own `NoResults`, which replaces FrogBot's empty state. A collection with its own
   * `CreateButton` also keeps Payload's empty state when it has no records, so it offers that button.
   */
  CustomNoResults?: ReactNode;
  /** The collection's own `CreateButton`, in place of the create button named for the record. */
  CreateButton?: ReactNode;
  /** The create button's label, `New task`. */
  createLabel: string;
  Description?: ReactNode;
  /** The rows whose done field this person can update, when that depends on the record. */
  doneEditable?: string[];
  /** The done records among the rows, found on the server from `admin.useAsDone`. */
  doneIds?: string[];
  /** The label of a saved filter's field that no longer applies and was cleared. */
  droppedFilter?: string;
  /** Why the collection list is empty, when it is; the trash keeps Payload's empty state. */
  empty?: ListEmpty;
  /** The collection list's column widths and row height; absent in the trash. */
  grid?: ListGridSettings;
  /** The columns each row can edit, by row id, when that depends on the record. */
  editableCells?: Record<string, string[]>;
  /** The columns this person can edit in place, from the list view's `editable`. */
  editableColumns?: string[];
  hasCreateButton: boolean;
  isEmpty: boolean;
  /** Payload's collection menu items, such as Export, which stay in the toolbar's menu. */
  listMenuItems?: ReactNode[];
  listProps: ListViewClientProps;
  /** Set when the list's query failed: what the error block says under its title. */
  loadError?: string;
  newDocumentURL: string;
  NoResults: ReactNode;
  /** False when a grouped list shows every group on one page, hiding the group page controls. */
  pagedGroups?: boolean;
  /** Each row's option color by record id, from the view's `color`. */
  rowColors?: Record<string, string>;
  summary?: ListFrameSummary;
  tabs: ViewTab[];
  Toolbar?: ReactNode[];
  /** The view's own sort and grouping, which the toolbar's clear buttons return to. */
  viewDefaults?: ViewDefaults;
  /** The list view's own actions and Reset to default, in the menu on its tab. */
  viewMenuItems?: ReactNode[];
  viewSlug?: string;
};

/**
 * Payload's list in the shared view frame: Payload's table, selection, bulk actions and page
 * controls, with FrogBot's header, tabs, toolbar and empty state around them.
 */
export function ListFrameClient({ listProps, ...frame }: ListFrameClientProps) {
  const { isInDrawer } = useListDrawerContext();

  if (isInDrawer) return <DefaultListView {...listProps} />;

  return <ListFrameInner {...frame} listProps={listProps} />;
}

function useRecordRows(doneIds: string[] | undefined) {
  const ref = useRef<HTMLDivElement>(null);
  const key = doneIds?.join('\n') ?? '';
  const { openId } = useRecordPanel();

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    const done = new Set(key ? key.split('\n') : []);

    const mark = () => {
      container
        .querySelectorAll<HTMLElement>('.table:not(.table--drag-preview) tbody > tr')
        .forEach((row) => {
          const id = rowRecordId(row);
          row.toggleAttribute('data-done', id !== undefined && done.has(id));
          row.toggleAttribute('data-selected', id !== undefined && id === openId);

          if (id !== undefined && id === openId) row.setAttribute('aria-current', 'true');
          else row.removeAttribute('aria-current');
        });
    };

    mark();
    const observer = new MutationObserver(mark);
    observer.observe(container, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, [key, openId]);

  return ref;
}

function RecordRows({
  checks,
  children,
  collectionSlug,
  doneEditable,
  doneIds,
  editableCells,
  editableColumns,
  footer,
}: {
  checks: boolean;
  children: ReactNode;
  collectionSlug: string;
  doneEditable?: string[];
  doneIds?: string[];
  editableCells?: Record<string, string[]>;
  editableColumns?: string[];
  footer?: (containerRef: RefObject<HTMLDivElement | null>) => ReactNode;
}) {
  const ref = useRecordRows(doneIds);
  const key = doneIds?.join('\n') ?? '';
  const done = useMemo(() => new Set(key ? key.split('\n') : []), [key]);

  return (
    <DoneRecordsProvider value={done}>
      <div ref={ref}>
        {editableColumns?.length ? (
          <CellToggleProvider
            cells={editableCells}
            collectionSlug={collectionSlug}
            columns={editableColumns}
          >
            {children}
          </CellToggleProvider>
        ) : (
          children
        )}
      </div>
      {checks && doneIds ? (
        <ListDoneChecks
          collectionSlug={collectionSlug}
          containerRef={ref}
          doneEditable={doneEditable}
          doneIds={doneIds}
        />
      ) : null}
      {editableColumns?.length ? (
        <CellEditing
          cells={editableCells}
          collectionSlug={collectionSlug}
          columns={editableColumns}
          containerRef={ref}
        />
      ) : null}
      {footer?.(ref)}
    </DoneRecordsProvider>
  );
}

function RefreshOnPanelSave() {
  const router = useRouter();

  useRecordPanelEvents(() => router.refresh());

  return null;
}

function useDroppedFilterNotice(field: string | undefined, preferenceKey: string) {
  const notify = useNotify();
  const { setPreference } = usePreferences();
  const shown = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!field || shown.current === field) return;

    shown.current = field;

    void setPreference<Record<string, unknown>>(preferenceKey, (current) => {
      const { where: _where, ...rest } = current ?? {};

      return rest;
    });

    window.requestAnimationFrame(() =>
      notify.info(`Your saved filter on "${field}" no longer applies and was cleared.`),
    );

    const url = new URL(window.location.href);

    if (url.searchParams.has('droppedFilter')) {
      url.searchParams.delete('droppedFilter');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}`);
    }
  }, [field, notify, preferenceKey, setPreference]);
}

function ListEmptyState({
  canCreate,
  empty,
  plural,
  singular,
}: {
  canCreate: boolean;
  empty: ListEmpty;
  plural: string;
  singular: string;
}) {
  const clear = useClearQuery();
  const panel = useRecordPanel();
  const { hasActiveFilters, query } = useListQuery();
  const hasUserFilters = Boolean(empty.filters?.length) || hasActiveFilters;
  const search = empty.search ?? (typeof query.search === 'string' ? query.search : undefined);

  const action =
    empty.reason === 'search'
      ? { label: hasUserFilters ? 'Clear search and filters' : 'Clear search', onClick: clear }
      : empty.reason === 'filters'
        ? hasUserFilters
          ? { label: 'Clear filters', onClick: clear }
          : undefined
        : canCreate
          ? { label: `New ${singular}`, onClick: () => panel.create({}) }
          : undefined;

  return (
    <ViewEmpty
      action={action}
      filters={empty.filters}
      plural={plural}
      reason={empty.reason}
      search={search}
      viewFilters={empty.viewFilters}
    />
  );
}

function ListResetView({
  adjusted,
  collectionSlug,
  viewSlug,
}: {
  adjusted: boolean;
  collectionSlug: string;
  viewSlug: string;
}) {
  const { rowHeight, settings, widths } = useListGrid();
  const changed = rowHeight !== settings.startHeight || Object.keys(widths).length > 0;

  if (!adjusted && !changed) return null;

  return (
    <ResetViewButton collectionSlug={collectionSlug} resetListPreference viewSlug={viewSlug} />
  );
}

function ListFrameInner({
  adjusted = false,
  doneEditable,
  doneIds,
  droppedFilter,
  empty,
  grid,
  editableCells,
  editableColumns,
  listProps,
  loadError,
  pagedGroups,
  rowColors,
  summary,
  viewSlug,
  ...frame
}: ListFrameClientProps) {
  const { collectionSlug, columnState, disableBulkDelete, disableBulkEdit, Table, viewType } =
    listProps;

  const { getEntityConfig } = useConfig();
  const { permissions } = useAuth();
  const { i18n } = useTranslation();
  const { data, isGroupingBy } = useListQuery();
  const {
    breakpoints: { s: smallBreak },
  } = useWindowInfo();

  const collectionConfig = getEntityConfig({ collectionSlug });
  const label = getTranslation(collectionConfig.labels.plural, i18n);
  const plural = label.toLowerCase();
  const singular = getTranslation(collectionConfig.labels.singular, i18n).toLowerCase();
  const router = useRouter();
  const { isTransitioning } = useRouteTransition();
  const pending = useDelayedFlag(isTransitioning, PROGRESS_DELAY);
  const resetView = useResetView({
    collectionSlug,
    resetListPreference: true,
    viewSlug: viewSlug ?? 'list',
  });

  const ownEmpty =
    empty && !frame.CustomNoResults && !(empty.reason === 'none' && frame.hasCreateButton)
      ? empty
      : undefined;

  const ownStates = Boolean(ownEmpty || loadError);

  useDroppedFilterNotice(droppedFilter, getViewPreferenceKey(collectionSlug, viewSlug ?? 'list'));
  const docs = data?.docs ?? [];
  const upload = collectionConfig.upload;
  const canBulkUpload =
    listProps.hasCreatePermission &&
    viewType !== 'trash' &&
    Boolean(upload && upload.bulkUpload && !upload.hideFileInputOnCreate);

  const aiFields = aiBulkMenuFields({
    canUpdate: Boolean(permissions?.collections?.[collectionSlug]?.update),
    fields: collectionConfig.fields,
    isInDrawer: false,
    viewType,
  });

  const selection = (
    <ListSelection
      collectionConfig={collectionConfig}
      disableBulkDelete={disableBulkDelete}
      disableBulkEdit={disableBulkEdit}
      hasDeletePermission={listProps.hasDeletePermission}
      hasTrashPermission={listProps.hasTrashPermission}
      key="list-selection"
      label={label}
      showSelectAllAcrossPages={!isGroupingBy}
      viewType={viewType}
    />
  );

  const footer =
    docs.length > 0 && !isGroupingBy ? (
      <PageControls
        AfterPageControls={
          smallBreak ? <div className="collection-list__list-selection">{selection}</div> : null
        }
        collectionConfig={collectionConfig}
        tableId={`payload-table-${collectionSlug}`}
      />
    ) : docs.length > 0 && isGroupingBy && pagedGroups !== false && (data?.totalPages ?? 0) > 1 ? (
      <PageControls collectionConfig={collectionConfig} />
    ) : null;

  const table = loadError ? (
    <ViewError
      error={new Error(loadError)}
      onReset={() => void resetView()}
      onRetry={() => router.refresh()}
      plural={plural}
    />
  ) : (
    <ListErrorBoundary
      onReset={() => void resetView()}
      onRetry={() => router.refresh()}
      plural={plural}
    >
      <RelationshipProvider>{Table}</RelationshipProvider>
      {ownEmpty ? (
        <ListEmptyState
          canCreate={listProps.hasCreatePermission}
          empty={ownEmpty}
          plural={plural}
          singular={singular}
        />
      ) : null}
    </ListErrorBoundary>
  );

  const view = (
    <TableColumnsProvider collectionSlug={collectionSlug} columnState={columnState}>
      <SelectionProvider docs={docs} totalDocs={data?.totalDocs ?? 0}>
        <CollectionViewFrame
          {...frame}
          collectionSlug={collectionSlug}
          controls={{
            disableQueryPresets:
              collectionConfig.enableQueryPresets !== true ||
              Boolean(listProps.disableQueryPresets),
            queryPreset: listProps.queryPreset,
            queryPresetPermissions: listProps.queryPresetPermissions,
            renderedFilters: listProps.renderedFilters,
            resolvedFilterOptions: listProps.resolvedFilterOptions,
          }}
          displayOptions={grid ? <RowHeightOptions /> : undefined}
          enableColumns
          Footer={footer}
          hasCreatePermission={listProps.hasCreatePermission}
          hasDeletePermission={Boolean(listProps.hasDeletePermission)}
          HeaderActions={!smallBreak && !isGroupingBy ? [selection] : undefined}
          TitleActions={
            canBulkUpload
              ? [<BulkUploadButton collectionSlug={collectionSlug} key="bulk" />]
              : undefined
          }
          listMenuItems={[
            ...(frame.listMenuItems ?? []),
            ...aiFields.map((field) => (
              <AIFieldListMenuItem
                collectionSlug={collectionSlug}
                field={field}
                key={`ai-bulk-${field.name}`}
              />
            )),
          ]}
          Toolbar={
            grid
              ? [
                  ...(frame.Toolbar ?? []),
                  <ListResetView
                    adjusted={adjusted}
                    collectionSlug={collectionSlug}
                    key="reset-view"
                    viewSlug={viewSlug ?? 'list'}
                  />,
                ]
              : frame.Toolbar
          }
          isEmpty={ownStates ? false : frame.isEmpty}
          type="list"
          viewType={viewType}
        >
          <RefreshOnPanelSave />
          <ViewProgress active={pending} />
          <RecordRows
            checks={viewType !== 'trash'}
            collectionSlug={collectionSlug}
            doneEditable={doneEditable}
            doneIds={doneIds}
            editableCells={editableCells}
            editableColumns={editableColumns}
            footer={
              summary && !frame.isEmpty
                ? (containerRef) => (
                    <ListSummary
                      {...summary}
                      collectionSlug={collectionSlug}
                      containerRef={containerRef}
                    />
                  )
                : undefined
            }
          >
            {grid ? (
              <ListGrid pending={pending} rowColors={rowColors}>
                {table}
              </ListGrid>
            ) : (
              table
            )}
          </RecordRows>
        </CollectionViewFrame>
      </SelectionProvider>
    </TableColumnsProvider>
  );

  return grid ? <ListGridProvider settings={grid}>{view}</ListGridProvider> : view;
}
