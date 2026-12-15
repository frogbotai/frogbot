'use client';

import { getTranslation, type TFunction } from '@payloadcms/translations';
import {
  CheckboxInput,
  ConfirmationModal,
  toast,
  Translation,
  useConfig,
  useLocale,
  useModal,
  useTranslation,
} from '@payloadcms/ui';
import { requests } from '@payloadcms/ui/shared';
import type { ViewTypes, Where } from 'payload';
import { formatAdminURL, mergeListSearchAndWhere } from 'payload/shared';
import * as qs from 'qs-esm';
import { Fragment, useCallback, useState } from 'react';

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
  const tf = (key: string, vars?: Record<string, unknown>) =>
    i18n.t(key as Parameters<typeof i18n.t>[0], vars);

  const [deletePermanently, setDeletePermanently] = useState(false);
  const confirmManyDeleteDrawerSlug = `${modalPrefix ? `${modalPrefix}-` : ''}confirm-delete-many-docs`;

  const handleDelete = useCallback(async () => {
    const deletingOneCollection = Object.keys(selections).length === 1;
    const result: DeleteManyResult = {};

    for (const [relationTo, { all, ids = [] }] of Object.entries(selections)) {
      const collectionConfig = collections.find(({ slug }) => slug === relationTo);

      if (!collectionConfig) continue;

      let whereConstraint: Where;

      if (all) {
        if (deletingOneCollection && where) {
          whereConstraint =
            viewType === 'trash'
              ? {
                  and: [
                    ...(Array.isArray(where.and) ? where.and : [where]),
                    { deletedAt: { exists: true } },
                  ],
                }
              : where;
        } else {
          whereConstraint =
            viewType === 'trash'
              ? { and: [{ id: { not_equals: '' } }, { deletedAt: { exists: true } }] }
              : { id: { not_equals: '' } };
        }
      } else {
        whereConstraint = {
          and: [
            { id: { in: ids } },
            ...(viewType === 'trash' ? [{ deletedAt: { exists: true } }] : []),
          ],
        };
      }

      const url = formatAdminURL({
        apiRoute: api,
        path: `/${relationTo}${qs.stringify(
          {
            limit: 0,
            locale,
            select: {},
            where: mergeListSearchAndWhere({
              collectionConfig,
              search: search ?? '',
              where: whereConstraint,
            }),
            ...(viewType === 'trash' ? { trash: true } : {}),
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
          const { plural, singular } = collectionConfig.labels;
          const successKey = !permanentlyDelete
            ? 'general:trashedCountSuccessfully'
            : viewType === 'trash' || (hasDeletePermission && deletePermanently)
              ? 'general:permanentlyDeletedCountSuccessfully'
              : 'general:deletedCountSuccessfully';

          toast.success(
            t(successKey, {
              count: deletedCount,
              label: getTranslation(deletedCount === 1 ? singular : plural, i18n),
            }),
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
    locale,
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
      <ConfirmationModal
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
      />
    </Fragment>
  );
}
