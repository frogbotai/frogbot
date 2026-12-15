'use client';

import { getTranslation } from '@payloadcms/translations';
import {
  CheckboxInput,
  ConfirmationModal,
  parseSearchParams,
  toast,
  useAuth,
  useConfig,
  useLocale,
  useModal,
  useRouteCache,
  useRouter,
  useSearchParams,
  useSelection,
  useTranslation,
} from '@payloadcms/ui';
import { requests } from '@payloadcms/ui/shared';
import type { ClientCollectionConfig, ViewTypes, Where } from 'payload';
import { combineWhereConstraints, formatAdminURL, mergeListSearchAndWhere } from 'payload/shared';
import * as qs from 'qs-esm';
import { Fragment, useState } from 'react';

import { readBulkResult } from './bulkResult.js';
import { keepFailedSelected } from './keepFailedSelected.js';
import { ListSelectionButton } from './ListSelectionBar.js';

/** Payload's bulk restore from trash, counting only the records the server returns as restored. */
export function RestoreMany({
  collection,
  modalPrefix,
  viewType,
  where,
}: {
  collection?: ClientCollectionConfig;
  modalPrefix?: string;
  viewType?: ViewTypes;
  where?: Where;
}) {
  const slug = collection?.slug;
  const confirmManyRestoreDrawerSlug = `${modalPrefix ? `${modalPrefix}-` : ''}confirm-restore-many-docs`;

  const { permissions } = useAuth();
  const {
    config: { collections, routes },
  } = useConfig();

  const locale = useLocale()?.code;
  const router = useRouter();
  const { clearRouteCache } = useRouteCache();
  const searchParams = useSearchParams();
  const selection = useSelection();
  const { count, getSelectedIds } = selection;
  const selectAll: string = selection.selectAll;
  const { openModal } = useModal();
  const { i18n, t } = useTranslation();

  const [restoreAsPublished, setRestoreAsPublished] = useState(false);

  const collectionConfig = collections.find((config) => config.slug === slug);
  const hasUpdatePermission = slug ? permissions?.collections?.[slug]?.update : false;

  if (selectAll === 'none' || !hasUpdatePermission || viewType !== 'trash' || !collectionConfig) {
    return null;
  }

  const selectingAll = selectAll === 'allAvailable';
  const selectedIDs = selectingAll ? [] : getSelectedIds();

  const handleRestore = async () => {
    const baseWhere = parseSearchParams(searchParams)?.where as Where;
    const whereConstraint: Where = selectingAll
      ? combineWhereConstraints([baseWhere, where, { deletedAt: { exists: true } }])
      : { and: [{ id: { in: selectedIDs } }, { deletedAt: { exists: true } }] };

    const url = formatAdminURL({
      apiRoute: routes.api,
      path: `/${collectionConfig.slug}${qs.stringify(
        {
          limit: 0,
          locale,
          select: {},
          trash: true,
          where: mergeListSearchAndWhere({
            collectionConfig,
            search: parseSearchParams(searchParams)?.search as string,
            where: whereConstraint,
          }),
        },
        { addQueryPrefix: true },
      )}`,
    });

    const body: Record<string, unknown> = { deletedAt: null };

    if (collectionConfig.versions?.drafts) {
      body._status = restoreAsPublished ? 'published' : 'draft';
    }

    let changed: (number | string)[] = [];
    let failed = true;

    try {
      const response = await requests.patch(url, {
        body: JSON.stringify(body),
        headers: { 'Accept-Language': i18n.language, 'Content-Type': 'application/json' },
      });

      const outcome = readBulkResult(response.status, await response.json().catch(() => null));

      changed = outcome.changedIDs;
      failed = outcome.failed;

      if (response.status < 400 || changed.length > 0) {
        const { plural, singular } = collectionConfig.labels;

        toast.success(
          t('general:restoredCountSuccessfully', {
            count: changed.length,
            label: getTranslation(changed.length === 1 ? singular : plural, i18n),
          }),
        );
      }

      if (failed) {
        const [reason = t('error:unknown'), ...details] = outcome.reasons;

        toast.error(reason, details.length > 0 ? { description: details.join('\n') } : {});
      }
    } catch {
      toast.error(t('error:unknown'));
    }

    const settled = keepFailedSelected({ selection, changedIDs: changed, failed });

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

  const labelString = getTranslation(
    count === 1 ? collectionConfig.labels.singular : collectionConfig.labels.plural,
    i18n,
  );

  return (
    <Fragment>
      <ListSelectionButton
        aria-label={t('general:restore')}
        onClick={() => openModal(confirmManyRestoreDrawerSlug)}
      >
        {t('general:restore')}
      </ListSelectionButton>
      <ConfirmationModal
        body={
          <Fragment>
            {t(
              collectionConfig.versions?.drafts
                ? 'general:aboutToRestoreAsDraftCount'
                : 'general:aboutToRestoreCount',
              { count, label: labelString },
            )}
            {collectionConfig.versions?.drafts && (
              <CheckboxInput
                checked={restoreAsPublished}
                id="restore-as-published-many"
                label={t('general:restoreAsPublished')}
                name="restore-as-published-many"
                onToggle={(event) => setRestoreAsPublished(event.target.checked)}
              />
            )}
          </Fragment>
        }
        confirmingLabel={t('general:restoring')}
        heading={t('general:confirmRestoration')}
        modalSlug={confirmManyRestoreDrawerSlug}
        onConfirm={handleRestore}
      />
    </Fragment>
  );
}
