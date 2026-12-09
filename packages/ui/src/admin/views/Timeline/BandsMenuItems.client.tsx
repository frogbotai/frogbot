'use client';

import { PopupList } from '@payloadcms/ui';

import { getBandControlsKey, useBandControls } from './bandControls.js';

/** The view menu's "Collapse all" and "Expand all" for a grouped timeline; nothing when ungrouped. */
export function BandsMenuItems({
  collectionSlug,
  viewSlug,
}: {
  collectionSlug: string;
  viewSlug: string;
}) {
  const controls = useBandControls(getBandControlsKey(collectionSlug, viewSlug));

  if (!controls) return null;

  return (
    <>
      <PopupList.Button id="collapse-bands" onClick={controls.collapseAll}>
        Collapse all
      </PopupList.Button>
      <PopupList.Button id="expand-bands" onClick={controls.expandAll}>
        Expand all
      </PopupList.Button>
    </>
  );
}
