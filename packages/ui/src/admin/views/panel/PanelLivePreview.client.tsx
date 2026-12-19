'use client';

import { useDocumentInfo, useLivePreviewContext } from '@payloadcms/ui';

/**
 * The record panel's live preview state, from Payload's `LivePreviewProvider` around the panel's
 * form. `available` when the collection sets `admin.livePreview` with a URL and the record is
 * saved. Toggling goes through Payload, which saves it as the person's `editViewType` preference
 * for the collection, the same choice the full edit page reads.
 */
export function usePanelLivePreview(): { available: boolean; on: boolean; toggle: () => void } {
  const { isLivePreviewEnabled, isLivePreviewing, setIsLivePreviewing, url } =
    useLivePreviewContext();

  const { id } = useDocumentInfo();
  const available = Boolean(
    isLivePreviewEnabled && url && id !== undefined && id !== null && id !== '',
  );

  return {
    available,
    on: available && isLivePreviewing,
    toggle: () => setIsLivePreviewing(!isLivePreviewing),
  };
}
