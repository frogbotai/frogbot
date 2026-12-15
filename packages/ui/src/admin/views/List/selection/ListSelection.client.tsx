'use client';

import './ListSelection.css';

import {
  EditMany,
  parseSearchParams,
  PublishMany,
  UnpublishMany,
  useAuth,
  useListQuery,
  useRouteCache,
  useRouter,
  useSearchParams,
  useSelection,
  useTranslation,
} from '@payloadcms/ui';
import type { ClientCollectionConfig, ViewTypes, Where } from 'payload';
import { combineWhereConstraints } from 'payload/shared';
import * as qs from 'qs-esm';
import { Fragment, useCallback, useMemo } from 'react';

import { DeleteMany, type DeleteManyResult } from './DeleteMany.client.js';
import { keepFailedSelected } from './keepFailedSelected.js';
import { ListSelectionBar, ListSelectionButton } from './ListSelectionBar.js';
import { RestoreMany } from './RestoreMany.client.js';

/** Props for {@link ListSelection}, the same as Payload's. */
export type ListSelectionProps = {
  collectionConfig?: ClientCollectionConfig;
  disableBulkDelete?: boolean;
  disableBulkEdit?: boolean;
  hasDeletePermission?: boolean;
  hasTrashPermission?: boolean;
  label: string;
  modalPrefix?: string;
  showSelectAllAcrossPages?: boolean;
  viewType?: ViewTypes;
  where?: Where;
};

/**
 * Payload's list selection bar, with a bulk delete that keeps the selection when the server
 * refuses the request and keeps only the failed rows selected when it changes some.
 */
export function ListSelection({
  collectionConfig,
  disableBulkDelete,
  disableBulkEdit,
  hasDeletePermission: hasDeletePermissionFromProps,
  hasTrashPermission: hasTrashPermissionFromProps,
  label,
  modalPrefix,
  showSelectAllAcrossPages = true,
  viewType,
  where,
}: ListSelectionProps) {
  const selection = useSelection();
  const { count, selectedIDs, toggleAll, totalDocs } = selection;
  const selectAll: string = selection.selectAll;
  const { t } = useTranslation();
  const { permissions } = useAuth();
  const { baseFilter, query } = useListQuery();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { clearRouteCache } = useRouteCache();

  const onActionSuccess = useCallback(() => toggleAll(), [toggleAll]);
  const bulkActionWhere = useMemo(() => {
    const combinedWhere = combineWhereConstraints([baseFilter, query?.where, where]);

    return Object.keys(combinedWhere).length > 0 ? combinedWhere : undefined;
  }, [baseFilter, query?.where, where]);

  if (count === 0) return null;

  const isTrashView = collectionConfig?.trash && viewType === 'trash';
  const collectionPermissions = collectionConfig
    ? permissions?.collections?.[collectionConfig.slug]
    : undefined;

  const hasDeletePermission =
    hasDeletePermissionFromProps ?? Boolean(collectionPermissions?.delete);

  const hasTrashPermission = hasTrashPermissionFromProps ?? hasDeletePermission;
  const canShowDeleteButton =
    viewType === 'trash' ? hasDeletePermission : hasDeletePermission || hasTrashPermission;

  const selectingAll = selectAll === 'allAvailable';
  const deleteIDs = selectingAll ? [] : selectedIDs;

  const afterDelete = (result: DeleteManyResult) => {
    const outcomes = Object.values(result);
    const settled = keepFailedSelected({
      selection,
      changedIDs: outcomes.flatMap((outcome) => outcome.ids),
      failed: outcomes.some((outcome) => outcome.failed),
    });

    if (settled === 'unchanged') return;

    const params = parseSearchParams(new URLSearchParams(window.location.search));

    void router.replace(
      qs.stringify(
        settled === 'kept' ? params : { ...params, page: selectingAll ? '1' : undefined },
        { addQueryPrefix: true },
      ),
    );

    clearRouteCache();
  };

  return (
    <div className="fb-list-selection">
      <ListSelectionBar
        count={count}
        ListActions={[
          !selectingAll && count < totalDocs && showSelectAllAcrossPages !== false ? (
            <ListSelectionButton
              aria-label={t('general:selectAll', { count: `${totalDocs}`, label })}
              id="select-all-across-pages"
              key="select-all"
              onClick={() => toggleAll(true)}
            >
              {t('general:selectAll', { count: `${totalDocs}`, label: '' }).trim()}
            </ListSelectionButton>
          ) : null,
        ].filter(Boolean)}
        SelectionActions={[
          !disableBulkEdit && !isTrashView && collectionConfig && (
            <Fragment key="bulk-actions">
              <EditMany
                collection={collectionConfig}
                count={count}
                ids={selectedIDs}
                modalPrefix={modalPrefix}
                onSuccess={onActionSuccess}
                selectAll={selectingAll}
                where={bulkActionWhere}
              />
              <PublishMany
                collection={collectionConfig}
                count={count}
                ids={selectedIDs}
                modalPrefix={modalPrefix}
                onSuccess={onActionSuccess}
                selectAll={selectingAll}
                where={bulkActionWhere}
              />
              <UnpublishMany
                collection={collectionConfig}
                count={count}
                ids={selectedIDs}
                modalPrefix={modalPrefix}
                onSuccess={onActionSuccess}
                selectAll={selectingAll}
                where={bulkActionWhere}
              />
            </Fragment>
          ),
          isTrashView && (
            <RestoreMany
              collection={collectionConfig}
              key="bulk-restore"
              modalPrefix={modalPrefix}
              viewType={viewType}
              where={bulkActionWhere}
            />
          ),
          !disableBulkDelete && canShowDeleteButton && collectionConfig && (
            <DeleteMany
              afterDelete={afterDelete}
              hasDeletePermission={hasDeletePermission}
              hasTrashPermission={hasTrashPermission}
              key="bulk-delete"
              modalPrefix={modalPrefix}
              search={parseSearchParams(searchParams)?.search as string}
              selections={{
                [collectionConfig.slug]: {
                  all: selectingAll,
                  ids: deleteIDs,
                  totalCount: selectingAll ? count : deleteIDs.length,
                },
              }}
              trash={Boolean(collectionConfig.trash)}
              viewType={viewType}
              where={bulkActionWhere}
            />
          ),
        ].filter(Boolean)}
      />
    </div>
  );
}
