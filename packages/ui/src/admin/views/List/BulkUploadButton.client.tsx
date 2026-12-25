'use client';

import { Button, useBulkUpload, useModal, useTranslation } from '@payloadcms/ui';

import { useRefreshNow } from '../records/useLiveRefresh.js';

/** Payload's list-header Bulk upload button, for upload collections that allow it. */
export function BulkUploadButton({ collectionSlug }: { collectionSlug: string }) {
  const { modalSlug, setCollectionSlug, setOnSuccess, setParentID } = useBulkUpload();
  const { openModal } = useModal();
  const [, refreshNow] = useRefreshNow();
  const { t } = useTranslation();

  const open = () => {
    setCollectionSlug(collectionSlug);
    setParentID(undefined);
    openModal(modalSlug);
    setOnSuccess(refreshNow);
  };

  return (
    <Button
      aria-label={t('upload:bulkUpload')}
      buttonStyle="pill"
      className="fb-slide-up-1"
      onClick={open}
      size="medium"
    >
      {t('upload:bulkUpload')}
    </Button>
  );
}
