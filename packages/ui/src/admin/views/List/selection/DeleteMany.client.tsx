'use client';

import { getTranslation, type TFunction } from '@payloadcms/translations';
import {
  CheckboxInput,
  toast,
  Translation,
  useConfig,
  useLocale,
  useModal,
  useTranslation,
} from '@payloadcms/ui';
import { requests } from '@payloadcms/ui/shared';
import type { ClientCollectionConfig, ViewTypes, Where } from 'payload';
import { formatAdminURL, mergeListSearchAndWhere } from 'payload/shared';
import * as qs from 'qs-esm';
import { Fragment, useCallback, useState } from 'react';

import { useNotify } from '../../notify.js';
import { ConfirmDelete } from '../../records/ConfirmDelete.client.js';
import { useRecordLabels } from '../../records/recordLabels.js';
import { hasVMs } from '../../records/state.js';
import { readBulkResult } from './bulkResult.js';
import { ListSelectionButton } from './ListSelectionBar.js';

/** What a bulk delete changed in one collection. */
export type DeleteManyCollectionResult = {
  deletedCount: number;
  ids: (number | string)[];
  failedIDs: (number | string)[];
  failed: boolean;
};

/** What a bulk delete changed, by collection slug. */
export type DeleteManyResult = Record<string, DeleteManyCollectionResult>;

/** Props for {@link DeleteMany}. */
export type DeleteManyProps = {
  /** Called after the requests finish, with what each collection actually changed. */
  afterDelete?: (result: DeleteManyResult) => void;
  hasDeletePermission?: boolean;
  hasTrashPermission?: boolean;
  modalPrefix?: string;
  search?: string;
  selections: Record<string, { all?: boolean; ids?: (number | string)[]; totalCount?: number }>;
  trash?: boolean;
  viewType?: ViewTypes;
  where?: Where;
};

/** Matches the selected records of one collection. */
function selectionQuery({
  collectionConfig,
  search = '',
  selections,
  viewType,
  where,
}: Pick<DeleteManyProps, 'search' | 'selections' | 'viewType' | 'where'> & {
  collectionConfig: ClientCollectionConfig;
}): { trash?: boolean; where: Where } {
  const { all, ids = [] } = selections[collectionConfig.slug] ?? {};
  const inTrash = viewType === 'trash' ? [{ deletedAt: { exists: true } }] : [];
  const everything =
    where && Object.keys(selections).length === 1 ? where : { id: { not_equals: '' } };

  const selected = all ? everything : { id: { in: ids } };

  return {
    where: mergeListSearchAndWhere({
      collectionConfig,
      search,
      where: { and: [selected, ...inTrash] },
    }),
    ...(viewType === 'trash' ? { trash: true } : {}),
  };
}

/**
 * Payload's bulk delete, counting only the records the server returns as changed and showing one
 * error per failed request, so a refused request never reports a success.
 */
export function DeleteMany({
  afterDelete,
  hasDeletePermission = false,
  hasTrashPermission = false,
  modalPrefix,
  search,
  selections,
  trash,
  viewType,
  where,
}: DeleteManyProps) {
  const { i18n, t } = useTranslation();
  const {
    config: {
      collections,
      routes: { api },
    },
  } = useConfig();

  const locale = useLocale()?.code;
  const { openModal } = useModal();
  const notify = useNotify();
  const labels = useRecordLabels();
  const tf = (key: string, vars?: Record<string, unknown>) =>
    i18n.t(key as Parameters<typeof i18n.t>[0], vars);

  const [deletePermanently, setDeletePermanently] = useState(false);
  const confirmManyDeleteDrawerSlug = `${modalPrefix ? `${modalPrefix}-` : ''}confirm-delete-many-docs`;

  const handleDelete = useCallback(async () => {
    const result: DeleteManyResult = {};

    for (const relationTo of Object.keys(selections)) {
      const collectionConfig = collections.find(({ slug }) => slug === relationTo);

      if (!collectionConfig) continue;

      const url = formatAdminURL({
        apiRoute: api,
        path: `/${relationTo}${qs.stringify(
          {
            limit: 0,
            locale,
            select: {},
            ...selectionQuery({ collectionConfig, search, selections, viewType, where }),
          },
          { addQueryPrefix: true },
        )}`,
      });

      const permanentlyDelete =
        viewType === 'trash' ||
        !(Boolean(collectionConfig.trash) && hasTrashPermission) ||
        (hasDeletePermission && deletePermanently);

      const headers = { 'Accept-Language': i18n.language, 'Content-Type': 'application/json' };

      try {
        const response = permanentlyDelete
          ? await requests.delete(url, { headers })
          : await requests.patch(url, {
              body: JSON.stringify({ deletedAt: new Date().toISOString() }),
              headers,
            });

        const outcome = readBulkResult(response.status, await response.json().catch(() => null));
        const deletedCount = outcome.changedIDs.length;

        if (response.status < 400 || deletedCount > 0) {
          const { plural, singular } = labels(relationTo);

          notify.success(
            permanentlyDelete ? 'frogbot:toastDeletedMany' : 'frogbot:toastTrashedMany',
            {
              count: deletedCount,
              objects: deletedCount === 1 ? singular : plural,
            },
          );
        }

        if (outcome.failed) {
          const [reason = t('error:unknown'), ...details] = outcome.reasons;

          toast.error(reason, details.length > 0 ? { description: details.join('\n') } : {});
        }

        result[relationTo] = {
          deletedCount,
          ids: outcome.changedIDs,
          failedIDs: outcome.failedIDs,
          failed: outcome.failed,
        };
      } catch {
        toast.error(t('error:unknown'));
        result[relationTo] = { deletedCount: 0, ids: [], failedIDs: [], failed: true };
      }
    }

    afterDelete?.(result);
  }, [
    selections,
    afterDelete,
    collections,
    deletePermanently,
    hasDeletePermission,
    hasTrashPermission,
    labels,
    locale,
    notify,
    search,
    api,
    i18n,
    viewType,
    where,
    t,
  ]);

  const { label: labelString, labelCount } = Object.entries(selections).reduce<{
    label: string;
    labelCount: number | undefined;
  }>(
    (acc, [key, value], index, array) => {
      const collectionConfig = collections.find(({ slug }) => slug === key);

      if (!collectionConfig) return acc;

      const totalCount = value.totalCount ?? 0;
      const collectionLabel = `${acc.labelCount !== undefined ? `${totalCount} ` : ''}${getTranslation(
        totalCount > 1 ? collectionConfig.labels.plural : collectionConfig.labels.singular,
        i18n,
      )}`;

      const label =
        index === array.length - 1 && index !== 0
          ? `${acc.label} and ${collectionLabel}`
          : index > 0
            ? `${acc.label}, ${collectionLabel}`
            : collectionLabel;

      return { label, labelCount: acc.labelCount ?? totalCount };
    },
    { label: '', labelCount: undefined },
  );

  const canTrash = Boolean(trash) && hasTrashPermission;
  const permanent = viewType === 'trash' || !canTrash || (hasDeletePermission && deletePermanently);

  const withVMs = collections.find(
    (collection) => collection.slug in selections && hasVMs(collection),
  );

  const open = () => {
    setDeletePermanently(false);
    openModal(confirmManyDeleteDrawerSlug);
  };

  return (
    <Fragment>
      <ListSelectionButton
        aria-label={t('general:delete')}
        className="delete-documents__toggle"
        onClick={open}
      >
        {t('general:delete')}
      </ListSelectionButton>
      <ConfirmDelete
        body={
          <Fragment>
            <p>
              {viewType === 'trash' && canTrash ? (
                <Translation
                  elements={{
                    '0': ({ children }) => <strong>{children}</strong>,
                    '1': ({ children }) => <strong>{children}</strong>,
                  }}
                  i18nKey="general:aboutToPermanentlyDeleteTrash"
                  t={i18n.t as TFunction}
                  variables={{ count: labelCount ?? 0, label: labelString }}
                />
              ) : permanent ? (
                tf('frogbot:deletePermanentlyCount', { count: labelCount, label: labelString })
              ) : (
                t('general:aboutToTrashCount', { count: labelCount, label: labelString })
              )}
            </p>
            {canTrash && hasDeletePermission && viewType !== 'trash' && (
              <CheckboxInput
                checked={deletePermanently}
                id={`${confirmManyDeleteDrawerSlug}-skip-trash`}
                label={t('general:deletePermanently')}
                name="delete-forever"
                onToggle={(event) => setDeletePermanently(event.target.checked)}
              />
            )}
          </Fragment>
        }
        confirmingLabel={t('general:deleting')}
        confirmLabel={
          permanent ? tf('frogbot:confirmDeletePermanently') : tf('frogbot:moveToTrash')
        }
        heading={t('general:confirmDeletion')}
        modalSlug={confirmManyDeleteDrawerSlug}
        onConfirm={handleDelete}
        permanent={permanent}
        vmQuery={
          withVMs
            ? selectionQuery({ collectionConfig: withVMs, search, selections, viewType, where })
            : undefined
        }
      />
    </Fragment>
  );
}
