'use client';

import { parseSearchParams, useRouteCache, useRouter, useSelection } from '@payloadcms/ui';
import * as qs from 'qs-esm';

import { keepFailedSelected } from './keepFailedSelected.js';

/** Settles the selection after a bulk action, then reloads the list unless nothing changed. */
export function useAfterBulkAction(): (result: {
  changedIDs: (number | string)[];
  failed: boolean;
}) => void {
  const selection = useSelection();
  const router = useRouter();
  const { clearRouteCache } = useRouteCache();
  const selectAll: string = selection.selectAll;
  const selectingAll = selectAll === 'allAvailable';

  return (result) => {
    const settled = keepFailedSelected({ selection, ...result });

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
}
