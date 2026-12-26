'use client';

import { getTranslation } from '@payloadcms/translations';
import {
  useConfig,
  useDocumentInfo,
  useDocumentTitle,
  useModal,
  useTranslation,
} from '@payloadcms/ui';

import { useNotify } from '../notify.js';
import { ConfirmDelete } from '../records/ConfirmDelete.client.js';
import { useRecordLabels } from '../records/recordLabels.js';
import { deleteRecord } from '../records/saveRecord.js';
import { hasVMs } from '../records/state.js';

function Emphasized({ text }: { text: string }) {
  const [before, rest = ''] = text.split('<1>');
  const [strong, after = ''] = rest.split('</1>');

  return (
    <p>
      {before}
      <strong>{strong}</strong>
      {after}
    </p>
  );
}

export function deleteModalSlug(collectionSlug: string | undefined): string {
  return `fb-record-panel-delete-${collectionSlug}`;
}

/**
 * Asks before deleting the panel's record, always saying the delete is permanent. `permanent`
 * names it on the button too, where the collection has a trash this delete skips.
 */
export function DeleteRecord({
  onDeleted,
  permanent,
}: {
  onDeleted: () => void;
  permanent: boolean;
}) {
  const { i18n, t } = useTranslation();
  const { config, getEntityConfig } = useConfig();
  const { closeModal } = useModal();
  const notify = useNotify();
  const labels = useRecordLabels();
  const { collectionSlug = '', id = '' } = useDocumentInfo();
  const { title } = useDocumentTitle();
  const collectionConfig = getEntityConfig({ collectionSlug });
  const modalSlug = deleteModalSlug(collectionSlug);
  const label = getTranslation(collectionConfig.labels.singular, i18n);

  const confirm = async () => {
    const object = labels(collectionSlug).singular;

    try {
      await deleteRecord({ api: config.routes.api, collectionSlug, id });
    } catch (error) {
      notify.error(error, { fallback: t('error:deletingTitle', { title }), object });

      return;
    } finally {
      closeModal(modalSlug);
    }

    notify.success('frogbot:toastDeleted', { object });
    onDeleted();
  };

  return (
    <ConfirmDelete
      body={
        <Emphasized
          text={t('general:aboutToPermanentlyDelete', { label, title: title || String(id) })}
        />
      }
      confirmLabel={t(permanent ? 'general:permanentlyDelete' : 'general:delete')}
      heading={t('general:confirmDeletion')}
      modalSlug={modalSlug}
      onConfirm={confirm}
      permanent
      vmQuery={
        hasVMs(collectionConfig) ? { trash: true, where: { id: { equals: id } } } : undefined
      }
    />
  );
}
