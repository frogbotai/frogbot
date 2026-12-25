'use client';

import { getTranslation } from '@payloadcms/translations';
import {
  PageControls,
  SelectionProvider,
  TableColumnsProvider,
  useConfig,
  useListDrawerContext,
  useListQuery,
  usePreferences,
  useRouteTransition,
  useTranslation,
} from '@payloadcms/ui';
import type { ListViewClientProps } from 'payload';
import { type ReactNode, useEffect, useRef } from 'react';

import { useDelayedFlag } from '../../../hooks/use-delayed-flag.js';
import { useAIListMenuItems } from '../../fields/AI/ListMenuItem.client.js';
import { RelationshipProvider } from '../../fields/RelationshipCell/provider.client.js';
import { CollectionViewFrame } from '../CollectionViewFrame.client.js';
import { deleteAccess } from '../deleteAccess.js';
import type { FrameSlots } from '../frame.js';
import { useNotify } from '../notify.js';
import { useRecordPanel, useRecordPanelEvents } from '../panel/recordPanelContext.client.js';
import { getViewPreferenceKey } from '../preferences.js';
import { useLiveRefresh, usePageRefresh } from '../records/useLiveRefresh.js';
import { useRecordChanges } from '../records/useRecordChanges.js';
import { ResetViewButton, useResetView } from '../ResetViewMenuItem.client.js';
import { PROGRESS_DELAY, useClearQuery } from '../states/useViewStates.js';
import { ViewEmpty, ViewError, ViewProgress } from '../states/ViewStates.js';
import { BulkSelection, SelectionAnnouncer } from './BulkSelection.client.js';
import { BulkUploadButton } from './BulkUploadButton.client.js';
import { DefaultListView } from './DefaultListView.client.js';
import {
  ListGrid,
  ListGridProvider,
  type ListGridSettings,
  useListGrid,
} from './grid/ListGrid.client.js';
import { RowHeightOptions } from './grid/RowHeightOptions.client.js';
import { GroupRowsProvider, useGroupRows } from './GroupRows.client.js';
import type { ListGroupsQuery } from './groupRows.js';
import { InlineAddRows } from './InlineAdd.client.js';
import type { InlineAddSetup } from './inlineAddFields.js';
import type { ListEmpty } from './listEmpty.js';
import { ListErrorBoundary } from './ListErrorBoundary.client.js';
import { RecordRows } from './RecordRows.client.js';
import type { RowProps } from './rowProps.js';
import { ListSummary, type ListSummaryProps } from './summary/ListSummary.client.js';

/** The footer totals' setup, resolved on the server for the collection's list view. */
export type ListFrameSummary = Omit<ListSummaryProps, 'collectionSlug' | 'containerRef'>;

export type ListFrameClientProps = FrameSlots &
  RowProps & {
    /** Whether the person's stored setup differs from the view's config, from the server. */
    adjusted?: boolean;
    /** The label of a saved filter's field that no longer applies and was cleared. */
    droppedFilter?: string;
    /**
     * Why the collection list is empty, when it is; the trash keeps Payload's empty state. So does a
     * collection with its own `CreateButton` when it has no records, so it offers that button.
     */
    empty?: ListEmpty;
    /** The collection list's column widths and row height; absent in the trash. */
    grid?: ListGridSettings;
    /** The columns this person can edit in place, from the list view's `editable`. */
    editableColumns?: string[];
    /** The query the rows of a grouped list's later groups load with, when it is grouped. */
    groupsQuery?: ListGroupsQuery;
    /** The ungrouped list's "+ Add" row; groups get theirs from the server-rendered table. */
    inlineAdd?: InlineAddSetup;
    isEmpty: boolean;
    /** Payload's collection menu items, such as Export, which stay in the toolbar's menu. */
    listMenuItems?: ReactNode[];
    listProps: ListViewClientProps;
    /** Set when the list's query failed: what the error block says under its title. */
    loadError?: string;
    /** False when a grouped list shows every group on one page, hiding the group page controls. */
    pagedGroups?: boolean;
    summary?: ListFrameSummary;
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

function RefreshOnChanges({ collectionSlug }: { collectionSlug: string }) {
  const refresh = useLiveRefresh();

  useRecordPanelEvents((event) => {
    if (event.type !== 'closed') refresh();
  });

  useRecordChanges({ collections: [collectionSlug], onChange: refresh });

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
  cellValues,
  doneEditable,
  doneIds,
  droppedFilter,
  empty,
  grid,
  groupsQuery,
  editableCells,
  editableColumns,
  inlineAdd,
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
  const { i18n } = useTranslation();
  const { data, isGroupingBy } = useListQuery();

  const collectionConfig = getEntityConfig({ collectionSlug });
  const label = getTranslation(collectionConfig.labels.plural, i18n);
  const plural = label.toLowerCase();
  const singular = getTranslation(collectionConfig.labels.singular, i18n).toLowerCase();
  const refreshPage = usePageRefresh();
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

  const groups = useGroupRows({
    query: groupsQuery,
    render: Table,
    rowProps: { cellValues, doneEditable, doneIds, editableCells, rowColors },
  });

  useDroppedFilterNotice(droppedFilter, getViewPreferenceKey(collectionSlug, viewSlug ?? 'list'));
  const docs = data?.docs ?? [];
  const upload = collectionConfig.upload;
  const canBulkUpload =
    listProps.hasCreatePermission &&
    viewType !== 'trash' &&
    Boolean(upload && upload.bulkUpload && !upload.hideFileInputOnCreate);

  const aiItems = useAIListMenuItems({ collectionSlug, viewType });

  const selection = (
    <BulkSelection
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
      onRetry={() => void refreshPage()}
      plural={plural}
    />
  ) : (
    <ListErrorBoundary
      onReset={() => void resetView()}
      onRetry={() => void refreshPage()}
      plural={plural}
    >
      <RelationshipProvider>
        <GroupRowsProvider value={groups.context}>{Table}</GroupRowsProvider>
      </RelationshipProvider>
      {groups.failed ? (
        <div className="fb-list-groups-failed">
          <ViewError onRetry={groups.retry} plural={plural} variant="pill" />
        </div>
      ) : null}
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
          TitleActions={
            canBulkUpload
              ? [<BulkUploadButton collectionSlug={collectionSlug} key="bulk" />]
              : undefined
          }
          listMenuItems={[...(frame.listMenuItems ?? []), ...aiItems]}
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
          Selection={isGroupingBy ? undefined : selection}
          type="list"
          viewType={viewType}
        >
          <RefreshOnChanges collectionSlug={collectionSlug} />
          <ViewProgress active={pending} />
          {isGroupingBy ? null : <SelectionAnnouncer />}
          <RecordRows
            cellValues={groups.rowProps.cellValues}
            checks={viewType !== 'trash'}
            collectionSlug={collectionSlug}
            doneEditable={groups.rowProps.doneEditable}
            doneIds={groups.rowProps.doneIds}
            editableCells={groups.rowProps.editableCells}
            editableColumns={editableColumns}
            footer={(containerRef) => (
              <>
                {inlineAdd && !isGroupingBy && !ownStates ? (
                  <InlineAddRows
                    collectionSlug={collectionSlug}
                    containerRef={containerRef}
                    deleteMode={
                      deleteAccess({
                        hasDeletePermission: listProps.hasDeletePermission,
                        hasTrashPermission: listProps.hasTrashPermission,
                        trash: collectionConfig.trash,
                      }).mode
                    }
                    setup={inlineAdd}
                  />
                ) : null}
                {summary && !frame.isEmpty ? (
                  <ListSummary
                    {...summary}
                    collectionSlug={collectionSlug}
                    containerRef={containerRef}
                  />
                ) : null}
              </>
            )}
          >
            {grid ? (
              <ListGrid pending={pending} rowColors={groups.rowProps.rowColors}>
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
