'use client';

import { PopupList, toast, useConfig } from '@frogbotai/ui/admin';
import { useState } from 'react';

/** "Index existing mentions" in the mentions list: indexes saved content without notifying anyone. */
export function BackfillMenuItem({ collectionSlug }: { collectionSlug?: string }) {
  const { config } = useConfig();
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);

    const response = await fetch(`${config.routes.api}/${collectionSlug ?? 'mentions'}/backfill`, {
      method: 'POST',
      credentials: 'include',
    }).catch(() => null);

    const problem = response?.ok
      ? null
      : ((await response?.json().catch(() => null)) as null | { title?: unknown });

    setBusy(false);

    if (response?.ok) toast.success('Indexing existing mentions. Refresh in a minute to see them.');
    else if (typeof problem?.title === 'string') toast.error(problem.title);
    else toast.error('Could not start indexing. Try again.');
  };

  return (
    <PopupList.Button disabled={busy} onClick={() => void start()}>
      Index existing mentions
    </PopupList.Button>
  );
}
