'use client';

import { useCallback, useEffect, useRef } from 'react';

import { recordEntry } from '../../../chat/panel/entries.js';
import { useSidePanel } from '../../../components/side-panel-host.js';

/**
 * Keeps the entry of the side panel around an embedded record panel naming the record it shows:
 * `follow` replaces the entry after the record panel moves on its own, to a record of
 * `collection` (the panel's own by default), and `rename` gives it the record's title once the
 * form knows it.
 */
export function useSidePanelRecord(collectionSlug: string): {
  follow: (id: string, label?: string, collection?: string) => void;
  rename: (id: string, title: string) => void;
} {
  const sidePanel = useSidePanel();
  const ref = useRef(sidePanel);

  useEffect(() => {
    ref.current = sidePanel;
  });

  const follow = useCallback(
    (id: string, label?: string, collection = collectionSlug) => {
      void ref.current?.open(recordEntry({ collection, id, label: label || `#${id}` }), {
        replace: true,
      });
    },
    [collectionSlug],
  );

  const rename = useCallback(
    (id: string, title: string) => {
      const entry = ref.current?.entry;
      const shown = recordEntry({ collection: collectionSlug, id, label: title });

      if (entry?.kind === shown.kind && entry.id === shown.id) void ref.current?.open(shown);
    },
    [collectionSlug],
  );

  return { follow, rename };
}
