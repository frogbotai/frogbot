'use client';

import { LivePreviewWindow, useDocumentInfo, useLivePreviewContext } from '@payloadcms/ui';
import { use } from 'react';
import { createPortal } from 'react-dom';

import { PanelTargets } from './PanelSlots.client.js';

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

/**
 * Payload's `LivePreviewWindow`, portalled beside the panel's scrolling body. While the preview is
 * on it takes the body's place; the form stays mounted under it, so typed edits survive the switch
 * and keep reaching the page. Payload renders the iframe on first use and never unmounts it, so
 * switching back is instant.
 */
export function PanelLivePreview() {
  const { preview } = use(PanelTargets);
  const { available } = usePanelLivePreview();
  const { collectionSlug } = useDocumentInfo();

  if (!preview || !available) return null;

  return createPortal(<LivePreviewWindow collectionSlug={collectionSlug} />, preview);
}
