'use client';

import { getTranslation } from '@payloadcms/translations';
import {
  Button,
  CheckboxInput,
  ConfirmationModal,
  parseSearchParams,
  useConfig,
  useLocale,
  useModal,
  useSearchParams,
  useTranslation,
} from '@payloadcms/ui';
import type { ViewTypes, Where } from 'payload';
import { combineWhereConstraints, formatAdminURL, mergeListSearchAndWhere } from 'payload/shared';
import * as qs from 'qs-esm';
import { type ReactNode, useState } from 'react';

import { useNotify } from '../notify.js';
import { useRecordLabels } from '../records/recordLabels.js';
import { SaveRecordError } from '../records/saveRecordError.js';

/** The records a bulk delete acts on: every match of the view's query, or the listed ids. */
export type DeleteManySelection = {
  all: boolean;
  count: number;
  ids: (number | string)[];
};

export type DeleteManyProps = {
  collectionSlug: string;
  /** Whether the person may delete for good. Off, the dialog never offers to skip the trash. */
  hasDeletePermission: boolean;
  /** Whether the person may move records to the trash, where the collection has one. */
  hasTrashPermission: boolean;
  /** Tells apart the dialogs of several lists on one page, such as one per group. */
  modalPrefix?: string;
  onDeleted: () => void;
  selection: DeleteManySelection;
  viewType?: ViewTypes;
  /** The view's query, used when the selection is `all`. */
  where?: Where;
};

/**
 * The list's Delete button and its confirmation. Each opening starts from the safe choice, the
 * trash where the collection has one, and the text and the confirm button name what will happen:
 * Move to trash, or Delete permanently for anything that can't be undone.
 */
export function DeleteMany({
  collectionSlug,
  hasDeletePermission,
  hasTrashPermission,
  modalPrefix,
  onDeleted,
  selection,
  viewType,
  where,
}: DeleteManyProps): ReactNode {
  const { config, getEntityConfig } = useConfig();
  const { i18n } = useTranslation();
  const locale = useLocale();
  const searchParams = useSearchParams();
  const { closeModal, openModal } = useModal();
  const notify = useNotify();
  const labels = useRecordLabels();
  const [skipTrash, setSkipTrash] = useState(false);

  const t = (key: string, vars?: Record<string, unknown>) =>
    i18n.t(key as Parameters<typeof i18n.t>[0], vars);

  const collectionConfig = getEntityConfig({ collectionSlug });
  const modalSlug = `${modalPrefix ? `${modalPrefix}-` : ''}confirm-delete-many-docs`;
  const isTrashView = viewType === 'trash';
  const canTrash = Boolean(collectionConfig.trash) && hasTrashPermission;
  const offerSkipTrash = canTrash && hasDeletePermission && !isTrashView;
  const permanent = isTrashView || !canTrash || (offerSkipTrash && skipTrash);
  const { count } = selection;

  const label = getTranslation(
    count === 1 ? collectionConfig.labels.singular : collectionConfig.labels.plural,
    i18n,
  );

  const open = () => {
    setSkipTrash(false);
    openModal(modalSlug);
  };

  const confirm = async () => {
    const chosen = selection.all
      ? (where ?? { id: { not_equals: '' } })
      : { id: { in: selection.ids } };

    const query = qs.stringify(
      {
        limit: 0,
        locale: locale?.code,
        select: {},
        where: mergeListSearchAndWhere({
          collectionConfig,
          search: String(parseSearchParams(searchParams)?.search ?? ''),
          where: isTrashView
            ? combineWhereConstraints([chosen, { deletedAt: { exists: true } }])
            : chosen,
        }),
        ...(isTrashView ? { trash: true } : {}),
      },
      { addQueryPrefix: true },
    );

    const response = await fetch(
      formatAdminURL({ apiRoute: config.routes.api, path: `/${collectionSlug}${query}` }),
      {
        body: permanent ? undefined : JSON.stringify({ deletedAt: new Date().toISOString() }),
        credentials: 'include',
        headers: { 'Accept-Language': i18n.language, 'Content-Type': 'application/json' },
        method: permanent ? 'DELETE' : 'PATCH',
      },
    );

    const body = (await response.json().catch(() => undefined)) as
      { docs?: unknown[]; errors?: { message?: string }[]; message?: string } | undefined;

    const done = body?.docs?.length ?? 0;
    const { plural, singular } = labels(collectionSlug);

    closeModal(modalSlug);

    if (done > 0) {
      notify.success(permanent ? 'frogbot:toastDeletedMany' : 'frogbot:toastTrashedMany', {
        count: done,
        objects: done === 1 ? singular : plural,
      });
    }

    if (body?.message && body.errors?.length) {
      notify.error(body.message, {
        description: body.errors.flatMap(({ message }) => (message ? [message] : [])).join('\n'),
      });
    } else if (!response.ok || body?.errors?.length) {
      notify.error(new SaveRecordError(response.statusText, response.status, body), {
        fallback: t('error:unknown'),
        object: plural,
      });
    }

    onDeleted();
  };

  return (
    <>
      <Button
        aria-label={t('general:delete')}
        buttonStyle="ghost"
        className="list-selection__button delete-documents__toggle"
        onClick={open}
      >
        {t('general:delete')}
      </Button>
      <ConfirmationModal
        body={
          <>
            <p>
              {permanent
                ? t('frogbot:deletePermanentlyCount', { count, label })
                : t('general:aboutToTrashCount', { count, label })}
            </p>
            {offerSkipTrash ? (
              <CheckboxInput
                checked={skipTrash}
                id={`${modalSlug}-skip-trash`}
                label={t('general:deletePermanently')}
                name="delete-forever"
                onToggle={(event) => setSkipTrash(event.target.checked)}
              />
            ) : null}
          </>
        }
        confirmingLabel={t('general:deleting')}
        confirmLabel={permanent ? t('frogbot:confirmDeletePermanently') : t('frogbot:moveToTrash')}
        heading={t('general:confirmDeletion')}
        modalSlug={modalSlug}
        onConfirm={confirm}
      />
    </>
  );
}
